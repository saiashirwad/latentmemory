import Foundation
import Synchronization

struct ATError: LocalizedError {
    let code: String
    var status: Int = 0

    var errorDescription: String? {
        switch code {
        case "Unsupported", "MethodNotImplemented", "XRPCNotSupported":
            return "This account’s server doesn’t support Spaces yet."
        case "SignIn", "invalid_grant", "ExpiredToken", "InvalidToken", "invalid_token":
            return "Sign in again to sync your Space."
        case "Canceled", "access_denied":
            return "Sign-in canceled."
        case "InvalidHandle":
            return "Check your handle and try again."
        case "Discovery":
            return "Couldn’t verify the account or its sign-in server."
        case "Browser":
            return "Couldn’t finish sign-in. Try again."
        case "Scopes", "invalid_scope", "InsufficientScope", "insufficient_scope":
            return "Allow access to your Latent Memory Space to sync."
        default:
            return status == 0 ? "Couldn’t contact the account server." :
                "The account server declined the request (HTTP \(status))."
        }
    }
}

// AT credentials are isolated from walk storage. A single actor owns the
// rotating refresh token even when the inbox and outbox sync concurrently.
actor ATAuth {
    nonisolated let did: String
    nonisolated let handle: String
    private let pds: String
    private let proof: ATProof?
    private var session: Session
    private var refreshing: Task<Void, Error>?
    private static let accounts = Mutex<[String: ATAuth]>([:])

    private struct Session: Codable {
        let did, handle, pds: String
        let oauth: ATOAuth?
        var access, refresh: String

        func save() throws {
            let text = String(decoding: try JSONEncoder().encode(self), as: UTF8.self)
            try KeychainTokens().save(text, for: "at:" + did)
        }
    }

    private init(_ session: Session, proof: ATProof?) {
        self.session = session
        self.proof = proof
        did = session.did
        handle = session.handle
        pds = session.pds
    }

    private static func register(_ session: Session, proof: ATProof?) throws -> ATAuth {
        try accounts.withLock { accounts in
            try session.save()
            let auth = ATAuth(session, proof: proof)
            accounts[session.did] = auth
            return auth
        }
    }

    static func restore(did: String) throws -> ATAuth {
        try accounts.withLock { accounts in
            if let active = accounts[did] { return active }
            guard let text = try? KeychainTokens().read(for: "at:" + did),
                  let saved = try? JSONDecoder().decode(Session.self, from: Data(text.utf8)),
                  saved.did == did else { throw ATError(code: "SignIn") }
            #if !(DEBUG && targetEnvironment(simulator))
            guard saved.oauth != nil else { throw ATError(code: "SignIn") }
            #endif
            let auth = ATAuth(saved, proof: try saved.oauth.map { try ATProof(key: $0.key) })
            accounts[did] = auth
            return auth
        }
    }

    static func forget(did: String) throws {
        try accounts.withLock { accounts in
            try KeychainTokens().remove(for: "at:" + did)
            accounts[did] = nil
        }
    }

    static func login(handle: String) async throws -> ATAuth {
        let account = try await ATAccount.discover(handle: handle)
        let browser = try await ATBrowser(issuer: account.server.issuer)
        return try await login(account, browser: browser)
    }

    static func login(_ account: ATAccount, browser: ATBrowser) async throws -> ATAuth {
        let (oauth, proof, tokens) = try await ATOAuth.login(account, browser: browser)
        try Task.checkCancellation()
        let session = Session(did: account.did, handle: account.handle, pds: account.pds,
                              oauth: oauth, access: tokens.access_token, refresh: tokens.refresh_token)
        return try register(session, proof: proof)
    }

    #if DEBUG && targetEnvironment(simulator)
    static func unloadFixture(did: String) {
        _ = accounts.withLock { $0.removeValue(forKey: did) }
    }

    private struct FixtureTokens: Decodable {
        let did, handle, accessJwt, refreshJwt: String
    }

    static func fixture(service: String, identifier: String, password: String) async throws -> ATAuth {
        guard let parts = URLComponents(string: service), let port = parts.port,
              (1...65535).contains(port), service == "http://127.0.0.1:\(port)",
              let url = URL(string: service + "/xrpc/com.atproto.server.createSession") else {
            throw ATError(code: "Discovery")
        }
        let body = try JSONEncoder().encode(["identifier": identifier, "password": password])
        let data = try await ATHTTP.data(ATHTTP.json(url, body))
        let auth = try JSONDecoder().decode(FixtureTokens.self, from: data)
        let session = Session(did: auth.did, handle: auth.handle, pds: service,
                              oauth: nil, access: auth.accessJwt, refresh: auth.refreshJwt)
        return try register(session, proof: nil)
    }
    #endif

    func request(_ method: String, query: [String: String] = [:], body: Data? = nil) async throws -> Data {
        guard method.hasPrefix("com.atproto.space."), method.utf8.allSatisfy({ $0 == 46 || (65...90).contains($0) || (97...122).contains($0) }),
              var parts = URLComponents(string: pds + "/xrpc/" + method) else { throw ATError(code: "Unsupported") }
        if !query.isEmpty { parts.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) } }
        // Form-style XRPC decoders treat bare '+' as a space in opaque cursors.
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        guard let url = parts.url else { throw ATError(code: "Unsupported") }
        let request = ATHTTP.json(url, body)
        let access = session.access
        do {
            return try await send(request, access)
        } catch let error as ATError where error.status == 401 || error.code == "ExpiredToken" {
            if session.access == access {
                if let refreshing {
                    try await refreshing.value
                } else {
                    let operation = Task { try await self.renew() }
                    refreshing = operation
                    defer { refreshing = nil }
                    try await operation.value
                }
            }
            return try await send(request, session.access)
        }
    }

    private func send(_ request: URLRequest, _ access: String) async throws -> Data {
        guard Self.accounts.withLock({ $0[did] === self }) else { throw ATError(code: "SignIn") }
        if let proof { return try await proof.data(request, access: access) }
        #if DEBUG && targetEnvironment(simulator)
        var request = request
        request.setValue("Bearer " + access, forHTTPHeaderField: "Authorization")
        return try await ATHTTP.data(request)
        #else
        throw ATError(code: "SignIn")
        #endif
    }

    private func renew() async throws {
        var next = session
        if let oauth = session.oauth, let proof {
            try await oauth.verifyAuthority(did: did, pds: pds)
            let tokens = try await oauth.exchange(["grant_type": "refresh_token", "refresh_token": session.refresh],
                                                  did: did, proof: proof)
            next.access = tokens.access_token
            next.refresh = tokens.refresh_token
        } else {
            #if DEBUG && targetEnvironment(simulator)
            guard let url = URL(string: pds + "/xrpc/com.atproto.server.refreshSession") else { throw ATError(code: "SignIn") }
            var request = ATHTTP.json(url, Data("{}".utf8))
            request.setValue("Bearer " + session.refresh, forHTTPHeaderField: "Authorization")
            let data = try await ATHTTP.data(request)
            let tokens = try JSONDecoder().decode(FixtureTokens.self, from: data)
            guard tokens.did == did else { throw ATError(code: "SignIn") }
            next.access = tokens.accessJwt
            next.refresh = tokens.refreshJwt
            #else
            throw ATError(code: "SignIn")
            #endif
        }
        // A late response must never undo sign-out or replace a newer login.
        try Self.accounts.withLock { accounts in
            guard accounts[did] === self else { throw ATError(code: "SignIn") }
            try next.save()
        }
        session = next
    }
}

private final class ATNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum ATHTTP {
    private static let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.urlCache = nil
        config.httpShouldSetCookies = false
        config.urlCredentialStorage = nil
        config.timeoutIntervalForRequest = 20
        return URLSession(configuration: config, delegate: ATNoRedirect(), delegateQueue: nil)
    }()

    static func json(_ url: URL, _ body: Data?) -> URLRequest {
        var request = URLRequest(url: url)
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }
        return request
    }

    static func call(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw ATError(code: "Discovery") }
        return (data, http)
    }

    static func data(_ request: URLRequest) async throws -> Data {
        let (data, http) = try await call(request)
        return try checked(data, http)
    }

    static func checked(_ data: Data, _ http: HTTPURLResponse) throws -> Data {
        guard (200..<300).contains(http.statusCode) else {
            struct Failure: Decodable { let error: String }
            let code = try? JSONDecoder().decode(Failure.self, from: data).error
            throw ATError(code: code ?? "HTTP", status: http.statusCode)
        }
        return data
    }
}
