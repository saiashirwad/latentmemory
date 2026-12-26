import SwiftUI

@main
struct LatentMemoryApp: App {
    @State private var walk: Walk

    init() {
        var directory = URL.applicationSupportDirectory.appending(path: "Walks")
        #if DEBUG && targetEnvironment(simulator)
        if let test = ProcessInfo.processInfo.environment["WALK_TEST"], let id = UUID(uuidString: test) {
            directory = URL.cachesDirectory.appending(path: id.uuidString)
        }
        #endif
        let store = WalkStore(demoCards: Card.samples, directory: directory)
        let model = Walk(store: store)
        #if DEBUG && targetEnvironment(simulator)
        // The local launch script delivers a one-use file in this app’s
        // sandbox, keeping the bearer token out of command arguments and logs.
        if CommandLine.arguments.contains("--simulator-speech") {
            let file = FileManager.default.temporaryDirectory.appending(path: "local-speech")
            defer { try? FileManager.default.removeItem(at: file) }
            struct SpeechHost: Decodable { let server: String, token: String }
            do {
                let host = try JSONDecoder().decode(SpeechHost.self, from: Data(contentsOf: file))
                try store.configureSpeech(server: host.server, token: host.token)
            } catch { model.warning = error.localizedDescription }
        }
        #endif
        _walk = State(initialValue: model)
    }

    var body: some Scene {
        WindowGroup {
            ReviewView(walk: walk, store: walk.store)
                .preferredColorScheme(.dark)
                .tint(.mintLeaf)
                .font(.outfit(17, 430))
        }
    }
}

struct ActionStyle: ButtonStyle {
    var fill: Color = .mintLeaf
    @Environment(\.isEnabled) private var enabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label.font(.outfit(18, 570)).foregroundStyle(Color.ink)
            .frame(maxWidth: .infinity, minHeight: 60)
            .background(fill, in: Capsule())
            .opacity(!enabled ? 0.55 : configuration.isPressed ? 0.75 : 1)
    }
}
