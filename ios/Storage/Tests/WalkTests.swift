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
    private static func handoff(root: URL, origin: String) async throws {
        let directory = root.appending(path: "tour")
        let tokens = TestTokens()
        func open() -> WalkStore { WalkStore(directory: directory, tokens: tokens) }
        var store = open()
        try store.configure(server: origin, token: "correct")
        let books: Set<String> = ["Recorder", "Shop"]
        _ = try await store.sync(books)
        let one = store.cards.first { $0.threadId == "recorder" }!
        let two = store.cards.first { $0.threadId == "shop" }!
        precondition(one.quote == "Leave it for my walk." && one.reason == "When can I act?")
        precondition(one.brief == "The recorder is ready." && one.resolved == false)
        let session = "mixed"
        let draft = Draft(cardId: one.id, sessionId: session, text: "Maybe after each reply.",
                          remaining: [one.id, two.id], walkSize: 2)
        var next = Draft(cardId: two.id, sessionId: session, remaining: [two.id], walkSize: 2)
        try store.saveDraft(draft)
        mustFail { try store.stage(draft, next: Draft(cardId: "missing", sessionId: session)) }
        store = open()
        precondition(store.held.isEmpty && store.draft == draft)
        let first = try store.stage(draft, next: next)
        store = open()
        precondition(store.held == [first] && store.draft == next)
        mustFail { try store.configure(server: "http://localhost:9091", token: "another") }
        mustFail { try store.revise(first.id, text: "\n ") }
        next.text = "Refund the buyer."
        try store.saveDraft(next)
        mustFail { try store.release(session) }
        let early = try await store.sync(books)
        precondition(early == 0 && !store.isPending(first))
        let second = try store.stage(next, next: nil)
        try store.revise(first.id, text: "Wait until I end the walk.")
        store = open()
        precondition(store.held.map(\.id) == [first.id, second.id] && store.draft == nil)
        precondition(store.held.first?.createdAt == first.createdAt && store.pendingCount == 0)

        // Interrupt release between the two questions. Neither can escape.
        let fault = try Ledger(directory: directory)
        try fault.run("""
            CREATE TRIGGER stop BEFORE UPDATE OF pending ON attempts WHEN OLD.id='\(second.id)'
            BEGIN SELECT RAISE(ABORT, 'full'); END
            """)
        mustFail { try store.release(session) }
        precondition(store.held.count == 2 && open().pendingCount == 0)
        try fault.run("DROP TRIGGER stop")
        let stale = open()
        try store.release(session)
        try store.release(session)
        mustFail { try stale.revise(first.id, text: "Changed after release") }
        store = open()
        precondition(store.isPending(first) && store.isPending(second) && store.held.isEmpty)
        mustFail { try store.revise(second.id, text: "Too late") }
        mustFail { try store.stage(next, next: nil) }

        // Simulate a crash after successful POST but before persisting its ack.
        try fault.run("""
            CREATE TRIGGER stop BEFORE UPDATE OF pending ON attempts WHEN NEW.pending=0 AND OLD.id='\(second.id)'
            BEGIN SELECT RAISE(ABORT, 'full'); END
            """)
        do {
            try await store.upload()
            fatalError("Expected a failed local acknowledgment")
        } catch {}
        try fault.run("DROP TRIGGER stop")
        let reopened = open()
        precondition(reopened.pendingCount == 2 && !store.isUploading)
        async let foreground = reopened.upload()
        async let reconnect = reopened.upload()
        let sent = try await (foreground, reconnect)
        precondition(max(sent.0, sent.1) == 2 && reopened.pendingCount == 0 && !reopened.isUploading)
        let retry = try await reopened.sync(books)
        precondition(retry == 0 && open().pendingCount == 0)
        let returned = open().cards
        precondition(returned.allSatisfy { $0.resolved == true })
        precondition(returned.first { $0.id == one.id }?.readAt != nil)
        precondition(returned.first { $0.id == two.id }?.readAt == nil)
    }

    @MainActor
    private static func rejectedWalks(root: URL, origin: String) async throws {
        let store = WalkStore(directory: root.appending(path: "blocked"), tokens: TestTokens())
        try store.configure(server: origin, token: "correct")
        _ = try await store.sync(["Recorder", "Shop"])
        let first = store.cards[0], second = store.cards[1]
        let conflict = try store.stage(Draft(cardId: first.id, sessionId: "conflict", text: "Keep it"), next: nil)
        try store.release("conflict")
        try store.stage(Draft(cardId: first.id, sessionId: "partial", text: "Together"), next: nil)
        try store.stage(Draft(cardId: second.id, sessionId: "partial", text: "Or nothing"), next: nil)
        try store.release("partial")
        let valid = try store.stage(Draft(cardId: second.id, sessionId: "valid", text: "Separate walk"), next: nil)
        try store.release("valid")
        let sent = try await store.sync(["Unselected"])
        precondition(sent == 1 && store.pendingCount == 3 && store.isPending(conflict) && !store.isPending(valid))
        precondition(store.uploadProblem != nil && store.cards.contains { $0.notebook == "Unselected" })
        try store.stage(Draft(cardId: first.id, sessionId: "later", text: "Next walk"), next: nil)
        try store.release("later")
        precondition(store.uploadProblem == nil)
        let retried = try await store.upload()
        precondition(retried == 4 && store.pendingCount == 0 && store.uploadProblem == nil)
        try store.stage(Draft(cardId: first.id, sessionId: "old", text: "Never split"), next: nil)
        try store.release("old")
        let unsupported = try await store.upload()
        precondition(unsupported == 0 && store.pendingCount == 1 && store.uploadProblem?.contains("Update") == true)
    }

    @MainActor
    private static func replacingCredentials(root: URL, origin: String) async throws {
        let directory = root.appending(path: "migrating")
        let tokens = TestTokens()
        var store = WalkStore(directory: directory, tokens: tokens)
        try store.configure(server: origin, token: "legacy")
        try await store.download(["Legacy"])
        try store.stage(Draft(cardId: store.cards[0].id, sessionId: "old", text: "Private"), next: nil)
        try store.release("old")
        let code = String(repeating: "b", count: 43)
        let invitation = try MacInvitation("latentmemory://pair?server=\(origin)&code=\(code)")
        precondition(store.needsLibraryConfirmation(invitation))
        mustFail { try store.configure(server: origin, token: "different") }
        do {
            _ = try await store.pair(invitation)
            fatalError("An unbound library requires explicit confirmation")
        } catch is WalkError {}
        let legacy = try await store.upload()
        precondition(legacy == 0 && store.pendingCount == 1 && store.uploadProblem != nil)
        _ = try await store.pair(invitation, confirmingLegacyLibrary: true)
        store = WalkStore(directory: directory, tokens: tokens)
        precondition(!store.needsLibraryConfirmation(invitation))
        let prior = try tokens.read(for: origin)
        do {
            _ = try await store.pair(invitation, confirmingLegacyLibrary: true)
            fatalError("A changed library ID must not replace a trusted pairing")
        } catch SyncIssue.libraryChanged {}
        mustFail { try store.configure(server: origin, token: "different") }
        precondition(tokens.tokens[origin] == prior)
        do {
            try await store.upload()
            fatalError("Sending to a different library must fail before POST")
        } catch SyncIssue.libraryChanged {}
        precondition(store.pendingCount == 1 && store.uploadProblem != nil)
        let sent = try await store.upload()
        precondition(sent == 1 && store.pendingCount == 0 && store.uploadProblem == nil)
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
        precondition(names == ["C++ & Rust", "Recorder", "Shop", "Unselected"])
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
        mustFail { try store.configure(server: origin, token: "wrong") }
        tokens.save("wrong", for: origin)
        try store.configure(server: origin, token: "")
        do {
            try await store.upload()
            fatalError("Expected rejection")
        } catch {}
        // An accepted request whose response never reached the phone.
        _ = try await MacSync(server: origin, token: "correct").request("attempts", body: JSONEncoder().encode(attempt))
        store = open()
        precondition(store.pendingCount == 1)
        tokens.save("correct", for: origin)
        let sent = try await store.upload()
        precondition(sent == 1 && open().pendingCount == 0 && store.attempts.count == 2)
        let repeated = try await store.upload()
        precondition(repeated == 0)
        try await handoff(root: root, origin: origin)
        try await rejectedWalks(root: root, origin: CommandLine.arguments[3])
        try await replacingCredentials(root: root, origin: CommandLine.arguments[4])
    }
}
