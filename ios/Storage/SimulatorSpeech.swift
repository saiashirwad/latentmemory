#if targetEnvironment(simulator)
import Foundation

private final class NoRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

struct SimulatorSpeech {
    let server: String
    let token: String

    private static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 12
        return URLSession(configuration: configuration, delegate: NoRedirects(), delegateQueue: nil)
    }()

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
}
#endif
