import Combine
import Foundation

struct Card: Codable, Equatable, Identifiable {
    // Intentionally omit evaluator context. Older servers and cached rows
    // might include it, but it never belongs in the phone's presentation model.
    let id, notebook, prompt, createdAt: String
    var threadId, quote, reason, brief, readAt: String?
    var resolved: Bool?
}

struct Attempt: Codable, Equatable, Identifiable {
    let id, sessionId, cardId, transcript, createdAt: String
}

struct Draft: Codable, Equatable {
    let cardId: String
    var sessionId: String
    var text = ""
    var recordingURL: URL?
    var transcribed = false
    var recordedAt: String?
    var remaining: [String]?
    var walkSize: Int?
    var previousRecordings: [URL]?
    var pendingFrom: Int?

    var clips: [URL] { (previousRecordings ?? []) + [recordingURL].compactMap { $0 } }

    mutating func rebase(in directory: URL) {
        // iOS can move the app container between launches.
        func local(_ url: URL) -> URL { directory.appending(path: url.lastPathComponent) }
        recordingURL = recordingURL.map(local)
        previousRecordings = previousRecordings?.map(local)
    }
}

struct Notebook: Decodable, Equatable, Identifiable {
    let name: String
    let count: Int
    var id: String { name }
}

private func json<T: Encodable>(_ value: T) throws -> String {
    String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
}

private func decode<T: Decodable>(_ json: String) throws -> T {
    try JSONDecoder().decode(T.self, from: Data(json.utf8))
}

@MainActor
final class WalkStore: ObservableObject {
    @Published private(set) var cards: [Card] = []
    @Published private(set) var attempts: [Attempt] = []
    @Published private(set) var draft: Draft?
    @Published private(set) var recordings: [Draft] = []
    @Published private(set) var server = ""
    @Published private(set) var subscriptions = Set<String>()
    @Published private(set) var lastSync: Date?
    @Published private(set) var loadError: String?
    @Published private var pending: Set<String> = []
    @Published private var staged: Set<String> = []
    @Published private(set) var isUploading = false
    @Published private(set) var uploadProblem: String?
    private var uploadTask: Task<Int, Error>?

    var pendingCount: Int { pending.count }
    var held: [Attempt] { staged.isEmpty ? [] : attempts.filter { staged.contains($0.id) } }
    func isPending(_ attempt: Attempt) -> Bool { pending.contains(attempt.id) }

    private let demoCards: [Card]
    private let directory: URL
    private let tokens: AccessTokens
    private var ledger: Ledger?

    init(demoCards: [Card] = [],
         directory: URL = URL.applicationSupportDirectory.appending(path: "Walks"),
         tokens: AccessTokens = KeychainTokens()) {
        self.demoCards = demoCards
        self.directory = directory
        self.tokens = tokens
        reload()
    }

    func reload() {
        do {
            let db = try Ledger(directory: directory)
            let origin = try db.run("SELECT value FROM settings WHERE key='server'").first ?? ""
            try load(db, origin)
            ledger = db
            loadError = nil
        } catch {
            ledger = nil
            loadError = error.localizedDescription
        }
    }

    private func database() throws -> Ledger {
        guard let ledger else { throw WalkError(loadError ?? "Reopen local storage.") }
        return ledger
    }

    // Switching the Mac never sends another Mac's answers to the new endpoint.
    // Demo answers have an empty origin and never enter the outbox.
    private func load(_ db: Ledger, _ origin: String) throws {
        let library: [Card] = try db.run("SELECT json FROM cards WHERE server=? ORDER BY rowid", origin).map(decode)
        let history: [Attempt] = try db.run("SELECT json FROM attempts WHERE server IN ('',?) ORDER BY rowid", origin).map(decode)
        // Preserve the original outbox values (0 = final, 1 = queued).
        // 2 means editable on this phone until the whole walk is released.
        let queue = try db.run("SELECT id FROM attempts WHERE server=? AND server<>'' AND pending=1", origin)
        let unreleased = try db.run("SELECT id FROM attempts WHERE server IN ('',?) AND pending=2", origin)
        func restore(_ data: String) throws -> Draft {
            var item: Draft = try decode(data)
            item.rebase(in: directory)
            return item
        }
        var current = try db.run("SELECT json FROM drafts WHERE server=?", origin).first.map(restore)
        let clips = try db.run("SELECT json FROM recordings WHERE server IN ('',?) ORDER BY rowid", origin).map(restore)
        let chosen = try db.run("SELECT value FROM settings WHERE key=?", "notebooks:" + origin).first
        let names: [String] = try chosen.map(decode) ?? library.map(\.notebook)
        let timestamp = try db.run("SELECT value FROM settings WHERE key=?", "sync:" + origin).first
        // Earlier versions released every answer immediately, even if the
        // walk had more questions. Keep the active draft, start a new batch.
        if let cursor = current, unreleased.isEmpty,
           history.contains(where: { $0.sessionId == cursor.sessionId }) {
            var migrated = cursor
            migrated.sessionId = UUID().uuidString
            try db.run("UPDATE drafts SET json=? WHERE server=?", json(migrated), origin)
            current = migrated
        }
        if origin != server {
            try db.run("INSERT OR REPLACE INTO settings VALUES ('server',?)", origin)
        }
        server = origin
        subscriptions = Set(names)
        lastSync = timestamp.flatMap { try? Date($0, strategy: .iso8601) }
        cards = library + demoCards
        attempts = history
        pending = Set(queue)
        staged = Set(unreleased)
        recordings = clips
        draft = current
    }

    func newRecordingURL() throws -> URL {
        _ = try database()
        return directory.appending(path: UUID().uuidString + ".caf")
    }

    private func replaceDraft(_ next: Draft?) {
        let unused = Set(draft?.clips ?? []).subtracting(next?.clips ?? [])
        draft = next
        for url in unused where isLocalRecording(url) {
            try? FileManager.default.removeItem(at: url)
        }
    }

    private func isLocalRecording(_ url: URL) -> Bool {
        url.isFileURL && url.pathExtension == "caf" && url.path == directory.appending(path: url.lastPathComponent).path
    }

    private func writeDraft(_ next: Draft?, to db: Ledger) throws {
        if let next {
            guard cards.contains(where: { $0.id == next.cardId }) else { throw WalkError("This card isn't available.") }
            let clips = next.clips
            let owners = Set(clips)
            guard clips.isEmpty || next.recordingURL != nil,
                  next.pendingFrom.map(clips.indices.contains) != false,
                  clips.allSatisfy(isLocalRecording), owners.count == clips.count,
                  clips.isEmpty || recordings.allSatisfy({ owners.isDisjoint(with: $0.clips) }) else {
                throw WalkError("Choose a local recording.")
            }
            try db.run("INSERT OR REPLACE INTO drafts VALUES (?,?)", server, json(next))
        } else {
            try db.run("DELETE FROM drafts WHERE server=?", server)
        }
    }

    func saveDraft(_ next: Draft?) throws {
        let db = try database()
        try writeDraft(next, to: db)
        replaceDraft(next)
    }

    // Move the pointer, never the audio file. A crash leaves exactly one owner.
    func keepRecording(next: Draft? = nil) throws {
        let db = try database()
        guard var clip = draft, let file = clip.recordingURL, !clip.transcribed,
              clip.clips.contains(where: { FileManager.default.fileExists(atPath: $0.path) }) else {
            throw WalkError("No recording found. You can still type an answer.")
        }
        guard next?.clips.isEmpty != false else { throw WalkError("Finish the current recording.") }
        clip.remaining = [clip.cardId]
        clip.walkSize = 1
        let demo = demoCards.contains { $0.id == clip.cardId }
        try db.transaction {
            try db.run("INSERT INTO recordings VALUES (?,?,?)", demo ? "" : server, file.lastPathComponent, json(clip))
            try writeDraft(next, to: db)
        }
        recordings.append(clip)
        draft = next
    }

    func reopen(_ clip: Draft) throws {
        let db = try database()
        guard staged.isEmpty else { throw WalkError("End this walk before opening a recording.") }
        guard let file = clip.recordingURL, let i = recordings.firstIndex(of: clip),
              draft?.recordingURL == nil, draft?.text.isEmpty != false else {
            throw WalkError("Finish your current answer first.")
        }
        var resumed = clip
        // Recovery can't append to a walk the user already handed off.
        if attempts.contains(where: { $0.sessionId == clip.sessionId }) {
            resumed.sessionId = UUID().uuidString
        }
        try db.transaction {
            try db.run("INSERT OR REPLACE INTO drafts VALUES (?,?)", server, json(resumed))
            try db.run("DELETE FROM recordings WHERE file=?", file.lastPathComponent)
        }
        recordings.remove(at: i)
        draft = resumed
    }

    @discardableResult
    func submit(_ answer: Draft) throws -> Attempt {
        try saveAnswer(answer, next: nil, hold: false)
    }

    /// Move the answer and advance the walk in the same commit. Neither
    /// background sync nor an explicit sync can see it in the outbox yet.
    @discardableResult
    func stage(_ answer: Draft, next: Draft?) throws -> Attempt {
        guard !attempts.contains(where: {
            $0.sessionId == answer.sessionId && (!staged.contains($0.id) || $0.cardId == answer.cardId)
        }) else { throw WalkError("Start a new walk to answer this question again.") }
        return try saveAnswer(answer, next: next, hold: true)
    }

    private func encodeAnswer(_ attempt: Attempt) throws -> String {
        guard !attempt.transcript.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              !attempt.transcript.contains("\0"), !attempt.sessionId.isEmpty else {
            throw WalkError("Enter an answer first.")
        }
        let data = try json(attempt)
        guard data.utf8.count <= 4 * 1024 * 1024 else { throw WalkError("This answer exceeds 4 MiB.") }
        return data
    }

    private func saveAnswer(_ answer: Draft, next: Draft?, hold: Bool) throws -> Attempt {
        let db = try database()
        guard answer.clips == (draft?.clips ?? []), next?.clips.isEmpty != false else {
            throw WalkError("The recording changed. Open the current draft before saving.")
        }
        guard answer.recordingURL == nil || answer.transcribed else {
            throw WalkError("Transcribe or discard the recording before saving.")
        }
        guard held.allSatisfy({ hold && $0.sessionId == answer.sessionId }),
              next == nil || next?.sessionId == answer.sessionId else { throw WalkError("End this walk first.") }
        guard cards.contains(where: { $0.id == answer.cardId }),
              draft == nil || (draft?.cardId == answer.cardId && draft?.sessionId == answer.sessionId)
        else { throw WalkError("Open the current draft before submitting.") }

        let attempt = Attempt(id: UUID().uuidString, sessionId: answer.sessionId, cardId: answer.cardId,
                              transcript: answer.text, createdAt: answer.recordedAt ?? Date.now.ISO8601Format())
        let data = try encodeAnswer(attempt)
        let demo = demoCards.contains(where: { $0.id == answer.cardId })
        let state = hold ? "2" : (demo ? "0" : "1")
        try db.transaction {
            try db.run("INSERT INTO attempts VALUES (?,?,?,?)", demo ? "" : server, attempt.id, data, state)
            try writeDraft(next, to: db)
        }
        attempts.append(attempt)
        if hold { staged.insert(attempt.id) }
        else if !demo { pending.insert(attempt.id); uploadProblem = nil }
        replaceDraft(next)
        return attempt
    }

    func revise(_ id: String, text: String) throws {
        let db = try database()
        let locked = WalkError("That walk has ended.")
        guard staged.contains(id), let i = attempts.firstIndex(where: { $0.id == id }) else { throw locked }
        let old = attempts[i]
        let revised = Attempt(id: id, sessionId: old.sessionId, cardId: old.cardId, transcript: text, createdAt: old.createdAt)
        let updated = try db.run("""
            UPDATE attempts SET json=? WHERE id=? AND server IN ('',?) AND pending=2 RETURNING id
            """, encodeAnswer(revised), id, server)
        guard updated == [id] else { throw locked }
        attempts[i] = revised
    }

    func release(_ sessionID: String) throws {
        let db = try database()
        let batch = held.filter { $0.sessionId == sessionID }
        guard !batch.isEmpty else { return }
        let outgoing = batch.filter { answer in !demoCards.contains { $0.id == answer.cardId } }
        guard try MacSync.walkBody(outgoing).count <= 32 * 1024 * 1024 else {
            throw WalkError("This walk exceeds 32 MiB. Shorten an answer before sending.")
        }
        let clearDraft = draft?.sessionId == sessionID
        if clearDraft, let draft, !draft.text.isEmpty || !draft.clips.isEmpty {
            throw WalkError("Finish this answer first.")
        }
        var queued = Set<String>()
        try db.transaction {
            for attempt in batch {
                let result = try db.run("""
                    UPDATE attempts SET pending=CASE WHEN server='' THEN 0 ELSE 1 END
                    WHERE id=? AND server IN ('',?) AND pending=2 RETURNING pending
                    """, attempt.id, server)
                guard let state = result.first else { throw WalkError("Reopen the walk to check its answers.") }
                if state == "1" { queued.insert(attempt.id) }
            }
            if clearDraft { try writeDraft(nil, to: db) }
        }
        staged.subtract(batch.map(\.id))
        pending.formUnion(queued)
        if !queued.isEmpty { uploadProblem = nil }
        if clearDraft { draft = nil }
    }

    private func checkSwitch(to origin: String) throws {
        guard origin != server else { return }
        guard !isUploading else { throw WalkError("Wait for sync to finish before switching Macs.") }
        guard staged.isEmpty else { throw WalkError("End this walk before switching Macs.") }
        if let draft, !draft.clips.isEmpty || !draft.text.isEmpty {
            throw WalkError("Finish this answer before switching Macs.")
        }
    }

    // An address can outlive a Mac or point at a different LM_HOME.
    // Bind its offline history to one library before replacing credentials.
    private func libraryId(for origin: String) throws -> String? {
        try database().run("SELECT value FROM settings WHERE key=?", "library:" + origin).first
    }

    private func verifyLibrary(_ id: String?, at origin: String) throws {
        if let expected = try libraryId(for: origin) {
            guard expected == id else { throw SyncIssue.libraryChanged }
        } else if let id {
            guard UUID(uuidString: id) != nil else { throw SyncIssue.libraryChanged }
            try database().run("INSERT INTO settings VALUES (?,?)", "library:" + origin, id)
        }
    }

    private func unboundLibrary(at origin: String) throws -> Bool {
        guard try libraryId(for: origin) == nil else { return false }
        return try !database().run("SELECT 1 FROM cards WHERE server=? LIMIT 1", origin).isEmpty
    }

    func needsLibraryConfirmation(_ invitation: MacInvitation) -> Bool {
        (try? unboundLibrary(at: invitation.server)) ?? true
    }

    func configure(server address: String, token raw: String) throws {
        try configure(server: address, token: raw, paired: false)
    }

    private func configure(server address: String, token raw: String, paired: Bool) throws {
        let db = try database()
        let origin = try MacSync.origin(address)
        try checkSwitch(to: origin)
        let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if token.isEmpty {
            _ = try tokens.read(for: origin)
        } else {
            guard token.utf8.allSatisfy({ (33...126).contains($0) }) else { throw WalkError("Check the Mac token.") }
            // Local Simulator setup can reuse a token. Replacing an existing
            // credential requires the checked pairing exchange below.
            if !paired, (try? tokens.read(for: origin)) != token,
               try libraryId(for: origin) != nil || unboundLibrary(at: origin) {
                throw WalkError("Scan a new code to confirm this Mac's library.")
            }
            try tokens.save(token, for: origin)
        }
        if origin != server { try load(db, origin) }
        uploadProblem = nil
    }

    private func connection() throws -> MacSync {
        guard !server.isEmpty else { throw WalkError("Connect your Mac first.") }
        return try MacSync(server: server, token: tokens.read(for: server), libraryId: libraryId(for: server))
    }

    #if targetEnvironment(simulator)
    func simulatorTranscript(_ file: URL) async throws -> String {
        let origin = URLComponents(string: server)?.host == "127.0.0.1" ? server : "http://127.0.0.1:8787"
        let client = MacSync(server: origin, token: try tokens.read(for: origin))
        return try await client.simulatorTranscript(file)
    }
    #endif

    private struct Index: Decodable {
        let notebooks: [Notebook]
        let libraryId: String?
    }

    private func index(_ client: MacSync) async throws -> Index {
        let data = try await client.request("notebooks")
        let result = try JSONDecoder().decode(Index.self, from: data)
        if let expected = client.libraryId, expected != result.libraryId { throw SyncIssue.libraryChanged }
        return result
    }

    func pair(_ invitation: MacInvitation, confirmingLegacyLibrary: Bool = false) async throws -> [Notebook] {
        let prior = server
        try checkSwitch(to: invitation.server)
        if !confirmingLegacyLibrary, try unboundLibrary(at: invitation.server) {
            throw WalkError("Confirm the original library before pairing again.")
        }
        let client = try await invitation.exchange(expectedLibrary: libraryId(for: invitation.server))
        let result = try await index(client)
        guard prior == server else { throw CancellationError() }
        try checkSwitch(to: invitation.server)
        try verifyLibrary(result.libraryId, at: client.server)
        try configure(server: client.server, token: client.token, paired: true)
        return result.notebooks
    }

    func notebooks() async throws -> [Notebook] {
        let client = try connection()
        let result = try await index(client)
        guard server == client.server else { throw CancellationError() }
        try verifyLibrary(result.libraryId, at: client.server)
        return result.notebooks
    }

    func sync(_ names: Set<String>) async throws -> Int {
        let prior = server
        let count = try await upload()
        guard prior == server else { throw CancellationError() }
        // Even a sync with zero selected notebooks should verify connectivity.
        if names.isEmpty { _ = try await notebooks() }
        try await download(names.sorted())
        guard prior == server else { throw CancellationError() }
        let db = try database()
        let now = Date.now
        try db.transaction {
            try db.run("INSERT OR REPLACE INTO settings VALUES (?,?)", "notebooks:" + server, json(names.sorted()))
            try db.run("INSERT OR REPLACE INTO settings VALUES (?,?)", "sync:" + server, now.ISO8601Format())
        }
        subscriptions = names
        lastSync = now
        return count
    }

    func download(_ names: [String]) async throws {
        struct Page: Decodable { let cards: [Card]; let libraryId: String? }
        var client = try connection()
        var updates: [Card] = []
        for name in names {
            let data = try await client.request("cards", notebook: name)
            let page = try JSONDecoder().decode(Page.self, from: data)
            guard server == client.server else { throw CancellationError() }
            try verifyLibrary(page.libraryId, at: client.server)
            client.libraryId = page.libraryId
            guard page.cards.allSatisfy({ card in
                card.notebook == name && !card.id.isEmpty && !card.id.contains("\0")
                    && !card.id.hasPrefix("demo-") && !demoCards.contains(where: { $0.id == card.id })
            }) else { throw WalkError("The Mac returned unexpected cards.") }
            updates += page.cards
        }
        guard server == client.server else { throw CancellationError() }
        let db = try database()
        try db.transaction {
            for card in updates {
                try db.run("INSERT INTO cards VALUES (?,?,?) ON CONFLICT(server,id) DO UPDATE SET json=excluded.json",
                           server, card.id, json(card))
            }
        }
        try load(db, server)
    }

    @discardableResult
    func upload() async throws -> Int {
        if let uploadTask { return try await uploadTask.value }
        if pending.isEmpty { return 0 }
        let client = try connection()
        let job = Task {
            defer { uploadTask = nil; isUploading = false }
            do { return try await drainOutbox(to: client) }
            catch let issue as SyncIssue {
                uploadProblem = issue.localizedDescription
                throw issue
            }
        }
        uploadTask = job
        isUploading = true
        return try await job.value
    }

    private func drainOutbox(to connection: MacSync) async throws -> Int {
        // Check the identity before sending any text. The header on the POST
        // also protects the write if the Mac changes libraries mid-request.
        let discovery = try await index(connection)
        guard connection.server == server else { throw CancellationError() }
        try verifyLibrary(discovery.libraryId, at: server)
        guard let id = discovery.libraryId else {
            uploadProblem = SyncIssue.outdated.localizedDescription
            return 0
        }
        var client = connection
        client.libraryId = id
        var tried = Set<String>()
        var blocked: SyncIssue?
        var sent = 0
        // A walk can end while an earlier one is in flight. Drain new releases
        // in the same job so a concurrent upload never misses its own batch.
        while !pending.isSubset(of: tried) {
            let batch = attempts.filter { isPending($0) && !tried.contains($0.id) }
            guard !batch.isEmpty else { throw WalkError("Reopen local storage.") }
            var walks = Dictionary(grouping: batch, by: \.sessionId)
            for attempt in batch {
                guard let walk = walks.removeValue(forKey: attempt.sessionId) else { continue }
                let ids = walk.map(\.id)
                tried.formUnion(ids)
                do {
                    try await client.sendWalk(walk)
                } catch let issue as SyncIssue {
                    switch issue {
                    case .authorization, .libraryChanged: throw issue
                    case .outdated:
                        uploadProblem = issue.localizedDescription
                        return sent
                    case .rejected, .unconfirmed:
                        blocked = blocked ?? issue
                        continue
                    }
                }
                guard server == client.server else { throw CancellationError() }
                let db = try database()
                try db.transaction {
                    for id in ids {
                        try db.run("UPDATE attempts SET pending=0 WHERE server=? AND id=? AND pending=1", server, id)
                    }
                }
                pending.subtract(ids)
                sent += ids.count
            }
        }
        uploadProblem = blocked?.localizedDescription
        return sent
    }
}
