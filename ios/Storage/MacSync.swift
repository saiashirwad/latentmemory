import Foundation
import Security

struct WalkError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

protocol AccessTokens {
    func save(_ token: String, for server: String) throws
    func read(for server: String) throws -> String
}

struct KeychainTokens: AccessTokens {
    private func query(_ server: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword,
         kSecAttrService: "LatentMemory.Mac",
         kSecAttrAccount: server]
    }

    func save(_ token: String, for server: String) throws {
        let key = query(server)
        let changes: [CFString: Any] = [kSecValueData: Data(token.utf8),
                                        kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]
        var status = SecItemUpdate(key as CFDictionary, changes as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(key.merging(changes) { _, value in value } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw WalkError("Couldn't save the Mac token in Keychain (\(status)).") }
    }

    func read(for server: String) throws -> String {
        var key = query(server)
        key[kSecReturnData] = true
        var item: CFTypeRef?
        let status = SecItemCopyMatching(key as CFDictionary, &item)
        if status == errSecItemNotFound { throw WalkError("Enter the token for this Mac.") }
        guard status == errSecSuccess, let data = item as? Data else {
            throw WalkError("Couldn't read the Mac token from Keychain (\(status)).")
        }
        return String(decoding: data, as: UTF8.self)
    }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct MacInvitation {
    let server: String
    let code: String

    init(_ input: String) throws {
        let invalid = WalkError("Use a new pairing link from your Mac.")
        guard let url = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme == "latentmemory", url.host == "pair", url.path.isEmpty,
              url.user == nil, url.password == nil, url.port == nil, url.fragment == nil,
              let items = url.queryItems, items.count == 2,
              let address = items.first(where: { $0.name == "server" })?.value,
              let key = items.first(where: { $0.name == "code" })?.value,
              key.utf8.count == 43, key.utf8.allSatisfy({ byte in
                  (65...90).contains(byte) || (97...122).contains(byte) || (48...57).contains(byte) || byte == 45 || byte == 95
              }) else { throw invalid }
        server = try MacSync.origin(address)
        #if os(iOS) && !targetEnvironment(simulator)
        guard server.hasPrefix("http://100.") else { throw WalkError("Use your Mac’s Tailscale address.") }
        #endif
        code = key
    }

    func exchange() async throws -> MacSync {
        struct Credential: Decodable { let token: String }
        let data = try await MacSync(server: server, token: code).request("pair", body: Data("{}".utf8))
        let token = try JSONDecoder().decode(Credential.self, from: data).token
        guard token.utf8.count == 43, token.utf8.allSatisfy({ (33...126).contains($0) }) else {
            throw WalkError("The Mac returned an invalid credential.")
        }
        return MacSync(server: server, token: token)
    }
}

struct MacSync {
    let server: String
    let token: String

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 12
        return URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }()

    static func origin(_ address: String) throws -> String {
        let trimmed = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = URLComponents(string: trimmed),
              let scheme = parts.scheme?.lowercased(), let host = parts.host?.lowercased(), !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.query == nil, parts.fragment == nil,
              parts.path.isEmpty || parts.path == "/", (1...65535).contains(parts.port ?? 1) else {
            throw WalkError("Enter your Mac's full server address, including http:// and the port.")
        }
        let ip = host.components(separatedBy: ".")
        let tailnet = ip.count == 4 && ip[0] == "100" && (64...127).contains(Int(ip[1]) ?? -1)
            && ip.allSatisfy { UInt8($0).map(String.init) == $0 }
        guard scheme == "https" || (scheme == "http" && (tailnet || host == "127.0.0.1" || host == "localhost")) else {
            throw WalkError("Use the Mac's Tailscale IPv4 address, localhost, or HTTPS.")
        }
        return "\(scheme)://\(host)" + (parts.port.map { ":\($0)" } ?? "")
    }

    #if targetEnvironment(simulator)
    // iOS Simulator advertises dictation assets but no compatible formats.
    // Never forward a recording to a configured network address.
    func simulatorTranscript(_ file: URL) async throws -> String {
        guard URLComponents(string: server)?.host == "127.0.0.1",
              let url = URL(string: server + "/v1/simulator/speech") else {
            throw WalkError("Pair Simulator with the loopback address on this Mac.")
        }
        var request = URLRequest(url: url, timeoutInterval: 310)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("audio/x-caf", forHTTPHeaderField: "Content-Type")
        let (data, response) = try await Self.session.upload(for: request, fromFile: file)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            if (response as? HTTPURLResponse)?.statusCode == 422 {
                throw WalkError("The Mac couldn’t recognize speech in this recording.")
            }
            throw WalkError("Run the Mac companion with --simulator-speech and pair Simulator locally.")
        }
        struct Result: Decodable { let transcript: String }
        let text = try JSONDecoder().decode(Result.self, from: data).transcript
        guard !text.isEmpty else { throw WalkError("No speech detected.") }
        return text
    }
    #endif

    func request(_ path: String, notebook: String? = nil, body: Data? = nil) async throws -> Data {
        guard var url = URL(string: server + "/v1/" + path) else { throw WalkError("Invalid Mac address.") }
        if let notebook {
            // Some HTTP servers treat a literal '+' as a space in form-encoded queries.
            var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
            parts.queryItems = [URLQueryItem(name: "notebook", value: notebook)]
            parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            url = parts.url!
        }
        var request = URLRequest(url: url)
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        let data: Data, response: URLResponse
        do {
            (data, response) = try await Self.session.data(for: request)
        } catch let error as URLError where error.code != .cancelled {
            throw WalkError("Can’t reach your Mac. Wake it and check Tailscale on both devices. Your answers are safe here.")
        }
        guard let http = response as? HTTPURLResponse else { throw WalkError("Unexpected Mac response.") }
        switch http.statusCode {
        case 200..<300: return data
        case 401, 403:
            throw WalkError(path == "pair" ? "That invitation expired or was used. Make a new one on your Mac." :
                            "Your Mac declined this connection. Pair again with a new invitation.")
        default: throw WalkError("The Mac returned HTTP \(http.statusCode). Your local data is safe.")
        }
    }
}
