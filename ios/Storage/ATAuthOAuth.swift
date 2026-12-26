import CryptoKit
import Foundation

private extension Data {
    var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    static func digest(_ input: String) -> String {
        Data(SHA256.hash(data: Data(input.utf8))).base64URL
    }
}

// The authorization server and the PDS can issue different DPoP challenges.
// Keep their nonces in memory, keyed by origin, and sign each retry anew.
actor ATProof {
    private let key: P256.Signing.PrivateKey
    private let header: String
    private var nonces: [String: String] = [:]

    init(key raw: Data) throws {
        let key = try P256.Signing.PrivateKey(rawRepresentation: raw)
        self.key = key
        let point = key.publicKey.x963Representation.dropFirst()
        let jwk = ["kty": "EC", "crv": "P-256", "x": point.prefix(32).base64URL, "y": point.suffix(32).base64URL]
        header = try JSONSerialization.data(withJSONObject: ["typ": "dpop+jwt", "alg": "ES256", "jwk": jwk]).base64URL
    }

    private func proof(_ request: URLRequest, access: String?, nonce: String?) throws -> String {
        guard let url = request.url else { throw ATError(code: "Discovery") }
        var claims: [String: Any] = ["htm": request.httpMethod ?? "GET",
            "htu": url.absoluteString.prefix(while: { $0 != "?" && $0 != "#" }).description,
            "jti": UUID().uuidString, "iat": Int(Date().timeIntervalSince1970)]
        if let nonce { claims["nonce"] = nonce }
        if let access { claims["ath"] = Data.digest(access) }
        let message = try header + "." + JSONSerialization.data(withJSONObject: claims).base64URL
        return try message + "." + key.signature(for: Data(message.utf8)).rawRepresentation.base64URL
    }

    func data(_ original: URLRequest, access: String? = nil) async throws -> Data {
        guard let url = original.url, let host = url.host else { throw ATError(code: "Discovery") }
        let origin = host + ":" + String(url.port ?? 443)
        var request = original
        if let access { request.setValue("DPoP " + access, forHTTPHeaderField: "Authorization") }
        for attempt in 0...1 {
            request.setValue(try proof(request, access: access, nonce: nonces[origin]), forHTTPHeaderField: "DPoP")
            let (data, http) = try await ATHTTP.call(request)
            guard let nonce = http.value(forHTTPHeaderField: "DPoP-Nonce"), !nonce.isEmpty else {
                throw ATError(code: "MissingNonce", status: http.statusCode)
            }
            nonces[origin] = nonce
            do {
                return try ATHTTP.checked(data, http)
            } catch let error as ATError {
                let challenge = http.value(forHTTPHeaderField: "WWW-Authenticate") ?? ""
                if attempt == 0 && (error.code == "use_dpop_nonce" || challenge.contains("use_dpop_nonce")) { continue }
                throw error
            }
        }
        throw ATError(code: "SignIn")
    }
}

struct ATOAuth: Codable {
    private static let scope = "atproto space:app.latentmemory.library?skey=personal&collection=app.latentmemory.entry&action=read_self&action=create&manage=create"
    static let clientID = "https://auth.latentmemory.app/ios.json"
    // A refresh must use the registration that issued the original grant.
    // Sessions from earlier builds have no stored client ID.
    private static let developmentID = "http://localhost/?" + form(["scope": scope])
    private let registration: String?

    let key: Data
    private let endpoint: URL

    struct Tokens: Decodable {
        let sub: String?
        let access_token, refresh_token, token_type, scope: String
    }

    static func login(_ account: ATAccount, browser: ATBrowser) async throws -> (ATOAuth, ATProof, Tokens) {
        let server = account.server
        #if DEBUG && targetEnvironment(simulator)
        let client = server.issuer.hasPrefix("http://localhost:") ? developmentID : clientID
        #else
        let client = clientID
        #endif
        let oauth = ATOAuth(registration: client, key: P256.Signing.PrivateKey().rawRepresentation,
                            endpoint: server.token_endpoint)
        let proof = try ATProof(key: oauth.key)
        let verifier = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64URL }
        let state = SymmetricKey(size: .bits256).withUnsafeBytes { Data($0).base64URL }
        let redirect = try await browser.redirect()
        defer { Task { @MainActor in browser.close() } }

        struct Pushed: Decodable { let request_uri: String }
        var params = [
            "client_id": client, "redirect_uri": redirect, "scope": scope,
            "state": state, "response_type": "code",
            "code_challenge": Data.digest(verifier), "code_challenge_method": "S256"
        ]
        if !account.handle.isEmpty { params["login_hint"] = account.handle }
        let data = try await proof.data(post(server.pushed_authorization_request_endpoint, params))
        let par = try JSONDecoder().decode(Pushed.self, from: data)
        let url = server.authorization_endpoint.appending(queryItems: [
            URLQueryItem(name: "client_id", value: client), URLQueryItem(name: "request_uri", value: par.request_uri)
        ])
        let code = try await browser.authorize(url, state: state)
        let tokens = try await oauth.exchange(["grant_type": "authorization_code", "redirect_uri": redirect,
                                               "code": code, "code_verifier": verifier], did: account.did, proof: proof)
        return (oauth, proof, tokens)
    }

    // Migration can move the account away from the server that issued this
    // session. Resolve by DID before sending a rotating refresh credential.
    func verifyAuthority(did: String, pds: String) async throws {
        #if DEBUG && targetEnvironment(simulator)
        if endpoint.host == "localhost" && pds.hasPrefix("http://localhost:") { return }
        #endif
        let current = try await ATAccount.resolve(did: did)
        guard pds == current.pds, endpoint == current.server.token_endpoint else {
            throw ATError(code: "SignIn")
        }
    }

    func exchange(_ params: [String: String], did: String, proof: ATProof) async throws -> Tokens {
        var params = params
        params["client_id"] = registration ?? Self.developmentID
        let data = try await proof.data(Self.post(endpoint, params))
        let tokens = try JSONDecoder().decode(Tokens.self, from: data)
        guard tokens.token_type.lowercased() == "dpop",
              tokens.sub == did || (tokens.sub == nil && params["grant_type"] == "refresh_token")
        else { throw ATError(code: "Discovery") }
        let granted = tokens.scope.split(separator: " ")
        guard granted.contains("atproto"), granted.contains(where: { $0.hasPrefix("space:app.latentmemory.library?") })
        else { throw ATError(code: "Scopes") }
        return tokens
    }

    private static func form(_ values: [String: String]) -> String {
        let plain = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return values.map { key, value in key + "=" + (value.addingPercentEncoding(withAllowedCharacters: plain) ?? "") }
            .joined(separator: "&")
    }

    private static func post(_ url: URL, _ params: [String: String]) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(form(params).utf8)
        return request
    }
}

struct ATAccount {
    let did, handle, pds: String
    let server: Issuer

    struct Issuer: Decodable {
        let issuer: String
        let authorization_endpoint, token_endpoint, pushed_authorization_request_endpoint: URL
        let authorization_response_iss_parameter_supported: Bool
        let require_pushed_authorization_requests: Bool
        let code_challenge_methods_supported, dpop_signing_alg_values_supported: [String]
    }

    private static func validHost(_ value: String) -> Bool {
        let labels = value.split(separator: ".", omittingEmptySubsequences: false)
        return labels.count > 1 && value.utf8.count <= 253 &&
            labels.last?.first?.isLetter == true && labels.allSatisfy { label in
                (1...63).contains(label.count) && label.first != "-" && label.last != "-" &&
                label.utf8.allSatisfy { $0 == 45 || (48...57).contains($0) || (97...122).contains($0) }
            }
    }

    private static func origin(_ value: String) throws -> String {
        guard let parts = URLComponents(string: value), let host = parts.host,
              validHost(host), parts.port != 443, (1...65535).contains(parts.port ?? 1),
              value == "https://" + host + (parts.port.map { ":\($0)" } ?? "")
        else { throw ATError(code: "Discovery") }
        return value
    }

    private static func metadata<T: Decodable>(_ address: String, types: Set<String> = ["application/json"]) async throws -> T {
        guard let url = URL(string: address) else { throw ATError(code: "Discovery") }
        let (data, http) = try await ATHTTP.call(URLRequest(url: url))
        guard http.statusCode == 200, let type = http.mimeType, types.contains(type),
              let result = try? JSONDecoder().decode(T.self, from: data)
        else { throw ATError(code: "Discovery") }
        return result
    }

    // Use Bluesky's public resolver for DNS TXT / HTTPS lookup, then independently
    // verify the reverse link, PDS and authorization issuer before showing login.
    static func discover(handle input: String) async throws -> ATAccount {
        var handle = input.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if handle.hasPrefix("@") { handle.removeFirst() }
        guard validHost(handle) else { throw ATError(code: "InvalidHandle") }
        struct Resolved: Decodable { let did: String }
        let resolved: Resolved = try await metadata("https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=" + handle)
        return try await resolve(did: resolved.did, expectedHandle: handle)
    }

    static func resolve(did: String, expectedHandle: String? = nil) async throws -> ATAccount {
        let document: String
        if did.hasPrefix("did:plc:"), did.dropFirst(8).count == 24,
           did.dropFirst(8).utf8.allSatisfy({ (97...122).contains($0) || (50...55).contains($0) }) {
            document = "https://plc.directory/" + did
        } else if did.hasPrefix("did:web:"), validHost(String(did.dropFirst(8))) {
            document = "https://" + did.dropFirst(8) + "/.well-known/did.json"
        } else {
            throw ATError(code: "Discovery")
        }
        struct Document: Decodable {
            struct Service: Decodable { let id, type, serviceEndpoint: String }
            let id: String
            let alsoKnownAs: [String]
            let service: [Service]
        }
        let doc: Document = try await metadata(document, types: ["application/json", "application/did+ld+json", "application/did+json"])
        let handle = doc.alsoKnownAs.first { $0.hasPrefix("at://") }.map { String($0.dropFirst(5)) }
        guard doc.id == did, expectedHandle == nil || expectedHandle == handle,
              let service = doc.service.first(where: { $0.id == "#atproto_pds" || $0.id == did + "#atproto_pds" }),
              service.type == "AtprotoPersonalDataServer" else { throw ATError(code: "Discovery") }
        let pds = try origin(service.serviceEndpoint.hasSuffix("/") ? String(service.serviceEndpoint.dropLast()) : service.serviceEndpoint)
        struct Resource: Decodable { let resource: String; let authorization_servers: [String] }
        let resource: Resource = try await metadata(pds + "/.well-known/oauth-protected-resource")
        guard resource.resource == pds, resource.authorization_servers.count == 1 else { throw ATError(code: "Discovery") }
        let issuer = try origin(resource.authorization_servers[0])
        let server: Issuer = try await metadata(issuer + "/.well-known/oauth-authorization-server")
        let endpoints = [server.authorization_endpoint, server.token_endpoint, server.pushed_authorization_request_endpoint]
        guard server.issuer == issuer, server.authorization_response_iss_parameter_supported,
              server.require_pushed_authorization_requests, server.code_challenge_methods_supported.contains("S256"),
              server.dpop_signing_alg_values_supported.contains("ES256"),
              endpoints.allSatisfy({ $0.absoluteString.hasPrefix(issuer + "/") && $0.fragment == nil && $0.query == nil })
        else { throw ATError(code: "Discovery") }
        return ATAccount(did: did, handle: handle ?? did, pds: pds, server: server)
    }
}
