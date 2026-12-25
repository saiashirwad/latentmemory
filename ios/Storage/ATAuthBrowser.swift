import Network
import SafariServices

// Keep Safari in the foreground of this app so the temporary loopback listener
// can receive the redirect without requesting background execution.
@MainActor
final class ATBrowser: NSObject, @MainActor SFSafariViewControllerDelegate {
    private let listener: NWListener
    private var closed = false
    private var browser: SFSafariViewController?
    private var waiting: CheckedContinuation<String, Error>?
    private var timeout: Task<Void, Never>?
    private var callback: (([URLQueryItem]) -> Result<String, Error>?)?
    private var failure: Error?
    private let issuer: String
    #if DEBUG && targetEnvironment(simulator)
    var testConsent: ((URL) async throws -> Void)?
    #endif

    init(issuer: String) throws {
        self.issuer = issuer
        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        listener = try NWListener(using: parameters)
        super.init()
    }

    func redirect() async throws -> String {
        listener.stateUpdateHandler = { [weak self] state in
            Task { @MainActor in
                guard let self else { return }
                switch state {
                case .ready:
                    guard let port = self.listener.port else { return self.fail(ATError(code: "Browser")) }
                    self.resume(.success("http://127.0.0.1:\(port.rawValue)/"))
                case .failed, .waiting:
                    self.fail(ATError(code: "Browser"))
                default:
                    break
                }
            }
        }
        listener.newConnectionHandler = { [weak self] connection in
            Task { @MainActor [connection] in
                guard let self, self.callback != nil else { return connection.cancel() }
                // A stalled local client cannot keep a socket open after the redirect.
                DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak connection] in connection?.cancel() }
                connection.start(queue: .main)
                self.receive(connection, Data())
            }
        }
        return try await wait { listener.start(queue: .main) }
    }

    func authorize(_ url: URL, state: String) async throws -> String {
        callback = { [issuer] items in
            func unique(_ name: String) -> String? {
                let matches = items.filter { $0.name == name }
                return matches.count == 1 ? matches[0].value : nil
            }
            guard unique("state") == state else { return nil }
            guard unique("iss") == issuer else { return .failure(ATError(code: "Discovery")) }
            guard !items.contains(where: { $0.name == "error" }), let code = unique("code"), !code.isEmpty
            else { return .failure(ATError(code: "Canceled")) }
            return .success(code)
        }
        #if DEBUG && targetEnvironment(simulator)
        if let testConsent {
            return try await wait {
                Task {
                    do { try await testConsent(url) }
                    catch { self.fail(error) }
                }
            }
        }
        #endif
        guard var host = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
            .first(where: { $0.activationState == .foregroundActive })?.keyWindow?.rootViewController
        else { throw ATError(code: "Browser") }
        while let presented = host.presentedViewController { host = presented }
        let safari = SFSafariViewController(url: url)
        safari.delegate = self
        safari.isModalInPresentation = true
        browser = safari
        return try await wait { host.present(safari, animated: true) }
    }

    private func wait(_ start: () -> Void) async throws -> String {
        if let failure { throw failure }
        try Task.checkCancellation()
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                waiting = continuation
                timeout = Task { [weak self] in
                    try? await Task.sleep(for: .seconds(300))
                    if !Task.isCancelled { self?.fail(ATError(code: "Browser")) }
                }
                start()
            }
        } onCancel: {
            Task { @MainActor in self.fail(CancellationError()) }
        }
    }

    private func receive(_ client: NWConnection, _ partial: Data) {
        client.receive(minimumIncompleteLength: 1, maximumLength: 8192) { [weak self] chunk, _, done, _ in
            Task { @MainActor in
                guard let self, let chunk, let callback = self.callback else { return client.cancel() }
                let data = partial + chunk
                guard data.count <= 16384 else { return client.cancel() }
                let request = String(decoding: data, as: UTF8.self)
                guard request.contains("\r\n\r\n") else {
                    return done ? client.cancel() : self.receive(client, data)
                }
                let line = request.prefix(while: { !$0.isNewline }).split(separator: " ")
                guard let port = self.listener.port, request.lowercased().contains("\r\nhost: 127.0.0.1:\(port.rawValue)\r\n"),
                      line.count == 3, line[0] == "GET", line[1].hasPrefix("/?"),
                      let items = URLComponents(string: String(line[1]))?.queryItems,
                      let result = callback(items) else { return client.cancel() }
                let response = "HTTP/1.1 200 OK\r\nConnection: close\r\nCache-Control: no-store\r\nContent-Length: 0\r\n\r\n"
                client.send(content: Data(response.utf8), completion: .contentProcessed { _ in client.cancel() })
                self.resume(result)
                self.close()
            }
        }
    }

    func safariViewControllerDidFinish(_ controller: SFSafariViewController) {
        fail(ATError(code: "Canceled"))
    }

    private func resume(_ result: Result<String, Error>) {
        timeout?.cancel()
        waiting?.resume(with: result)
        waiting = nil
    }

    private func fail(_ error: Error) {
        failure = error
        resume(.failure(error))
        close()
    }

    func close() {
        guard !closed else { return }
        closed = true
        callback = nil
        browser?.dismiss(animated: true)
        browser = nil
        listener.cancel()
    }
}
