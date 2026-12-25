import Foundation

private final class TestTokens: AccessTokens {
    var tokens: [String: String] = [:]
    func save(_ token: String, for server: String) { tokens[server] = token }
    func read(for server: String) throws -> String {
        guard let token = tokens[server] else { throw WalkError("No token") }
        return token
    }
}

@main
struct WalkTests {
    @MainActor
    static func main() async throws {
        let root = URL(filePath: CommandLine.arguments[1])
        let origin = CommandLine.arguments[2]
        let other = "http://100.111.222.123:8787"
        let demo = Card(id: "demo-sample", notebook: "Demo", prompt: "Explain", context: "", createdAt: "")
        let tokens = TestTokens()
        let directory = root.appending(path: "phone")
        func open() -> WalkStore { WalkStore(demoCards: [demo], directory: directory, tokens: tokens) }

        var store = open()
        precondition(store.loadError == nil)
        try store.submit(Draft(cardId: demo.id, sessionId: "session-a", text: "Demo only"))
        precondition(store.pendingCount == 0 && store.attempts.count == 1)
        try store.configure(server: origin + "/", token: "correct")
        let names = try await store.notebooks().map(\.name)
        precondition(names == ["C++ & Rust", "Unselected"])
        do {
            try await store.download([names[0], "Fail"])
            fatalError("Expected second notebook to fail")
        } catch {}
        store = open()
        precondition(store.cards == [demo])
        try await store.download([names[0]])
        try await store.download([names[0]])
        precondition(store.cards.count == 2 && store.cards[0].notebook == names[0])

        let card = store.cards[0]
        let audio = try store.newRecordingURL()
        var draft = Draft(cardId: card.id, sessionId: "session-b", text: "prefix", recordingURL: audio)
        try store.saveDraft(draft)
        try Data("recording".utf8).write(to: audio)
        store = open()
        precondition(store.draft == draft)
        do {
            try store.configure(server: other, token: "separate")
            fatalError("Changing servers must not hide a recording")
        } catch {}
        do {
            try store.submit(draft)
            fatalError("Untranscribed audio must survive")
        } catch {}
        draft.text = "   Answer\non café   "
        try store.keepRecording()
        store = open()
        precondition(store.draft == nil && store.recordings.count == 1 && store.pendingCount == 0)
        try store.reopen(store.recordings[0])
        store = open()
        precondition(store.recordings.isEmpty && store.draft?.recordingURL == audio)
        precondition(FileManager.default.fileExists(atPath: audio.path))
        draft.transcribed = true
        try store.saveDraft(draft)

        // Simulate a full disk just as the old draft would be deleted.
        let fault = try Ledger(directory: directory)
        try fault.run("CREATE TRIGGER stop BEFORE DELETE ON drafts BEGIN SELECT RAISE(ABORT, 'full'); END")
        do {
            try store.submit(draft)
            fatalError("Expected transaction failure")
        } catch {}
        store = open()
        precondition(store.draft == draft && store.attempts.count == 1 && FileManager.default.fileExists(atPath: audio.path))
        try fault.run("DROP TRIGGER stop")
        let attempt = try store.submit(draft)
        store = open()
        precondition(store.attempts.last == attempt && store.draft == nil && store.pendingCount == 1)
        precondition(!FileManager.default.fileExists(atPath: audio.path))

        try store.configure(server: other, token: "separate")
        store = open()
        precondition(store.pendingCount == 0 && store.cards == [demo] && store.attempts.count == 1)
        try store.configure(server: origin, token: "wrong")
        do {
            try await store.upload()
            fatalError("Expected rejection")
        } catch {}
        // An accepted request whose response never reached the phone.
        _ = try await MacSync(server: origin, token: "correct").request("attempts", body: JSONEncoder().encode(attempt))
        store = open()
        precondition(store.pendingCount == 1)
        try store.configure(server: origin, token: "correct")
        let sent = try await store.upload()
        precondition(sent == 1 && open().pendingCount == 0 && store.attempts.count == 2)
        let repeated = try await store.upload()
        precondition(repeated == 0)
    }
}
