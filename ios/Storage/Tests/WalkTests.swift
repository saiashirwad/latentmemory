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
    private static func mustFail(_ action: () throws -> Void, line: UInt = #line) {
        do {
            try action()
            fatalError("Expected an error at line \(line)")
        } catch {}
    }

    @MainActor
    private static func phoneOnly(root: URL, demo: Card, origin: String) async throws {
        var directory = root.appending(path: "offline")
        let tokens = TestTokens()
        func open() -> WalkStore { WalkStore(demoCards: [demo], directory: directory, tokens: tokens) }
        var store = open()
        let session = UUID().uuidString
        let first = try store.newRecordingURL()
        let second = try store.newRecordingURL()
        try Data([1]).write(to: first)
        try Data([2]).write(to: second)
        var draft = Draft(cardId: demo.id, sessionId: session, text: "prefix", recordingURL: first, transcribed: true)
        try store.saveDraft(draft)
        draft.previousRecordings = [first]
        draft.recordingURL = second
        draft.transcribed = false
        draft.pendingFrom = 1
        try store.saveDraft(draft)
        precondition(open().draft == draft)
        var invalid = draft
        invalid.pendingFrom = 2
        mustFail { try store.saveDraft(invalid) }
        invalid = draft
        invalid.previousRecordings = [root.appending(path: "outside.caf")]
        mustFail { try store.saveDraft(invalid) }
        mustFail { try store.stage(draft, next: nil) }
        mustFail { try store.keepRecording(next: Draft(cardId: "invalid", sessionId: session)) }
        precondition(open().draft == draft && open().recordings.isEmpty)
        let cursor = Draft(cardId: demo.id, sessionId: session)
        try store.keepRecording(next: cursor)
        let answer = try store.stage(Draft(cardId: demo.id, sessionId: session, text: "Local only"), next: nil)
        store = open()
        precondition(store.held == [answer] && store.pendingCount == 0)
        mustFail { try store.configure(server: origin, token: "correct") }
        mustFail { try store.reopen(store.recordings[0]) }
        try store.revise(answer.id, text: "Revised demo")
        try store.release(session)
        store = open()
        precondition(store.held.isEmpty && store.attempts.first?.transcript == "Revised demo")
        mustFail { try store.revise(answer.id, text: "Too late") }
        try store.configure(server: origin, token: "correct")
        let sent = try await store.upload()
        precondition(sent == 0 && store.pendingCount == 0 && !store.isPending(answer))

        // Reinstalling can move the sandbox while retaining the database.
        let moved = root.appending(path: "relocated")
        try FileManager.default.moveItem(at: directory, to: moved)
        directory = moved
        store = open()
        let clip = store.recordings[0]
        precondition(clip.clips == [first, second].map { moved.appending(path: $0.lastPathComponent) })
        precondition(clip.clips.allSatisfy { FileManager.default.fileExists(atPath: $0.path) })
        try store.reopen(clip)
        store = open()
        precondition(store.draft?.clips == clip.clips && store.draft?.pendingFrom == 1)
        precondition(store.draft?.sessionId != session)
        try store.saveDraft(nil)
        precondition(clip.clips.allSatisfy { !FileManager.default.fileExists(atPath: $0.path) })

        // A pre-upgrade active draft may share its walk ID with sent answers.
        try store.saveDraft(Draft(cardId: demo.id, sessionId: session, text: "Still editing"))
        store = open()
        precondition(store.draft?.sessionId != session && store.draft == open().draft)
        precondition(store.draft?.text == "Still editing")
    }

    @MainActor
    static func main() async throws {
        let root = URL(filePath: CommandLine.arguments[1])
        let origin = CommandLine.arguments[2]
        let other = "http://100.111.222.123:8787"
        let demo = Card(id: "demo-sample", notebook: "Demo", prompt: "Explain", createdAt: "")
        try await phoneOnly(root: root, demo: demo, origin: origin)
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
