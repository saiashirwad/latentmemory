import Combine
import Foundation

struct Card: Codable, Equatable, Identifiable {
    // Intentionally omit evaluator context. Older servers and cached rows
    // might include it, but it never belongs in the phone's presentation model.
    let id, notebook, prompt, createdAt: String
    var threadId, quote, reason, brief, readAt: String?
    var resolved: Bool?

    func sameSource(as other: Card) -> Bool {
        id == other.id && notebook == other.notebook && prompt == other.prompt &&
        createdAt == other.createdAt && threadId == other.threadId && quote == other.quote &&
        reason == other.reason && brief == other.brief
    }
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
    @Published private(set) var cacheConflict = false
    @Published private(set) var uploadProblem: String?
    private var uploadTask: Task<Int, Error>?

    var pendingCount: Int { pending.count }
    var held: [Attempt] { staged.isEmpty ? [] : attempts.filter { staged.contains($0.id) } }
    func isPending(_ attempt: Attempt) -> Bool { pending.contains(attempt.id) }

    private let demoCards: [Card]
    private let directory: URL
    private var ledger: Ledger?

    init(demoCards: [Card] = [],
         directory: URL = URL.applicationSupportDirectory.appending(path: "Walks")) {
        self.demoCards = demoCards
        self.directory = directory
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

    // Each DID has a separate cache, active draft and outbox.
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
        if !outgoing.isEmpty { _ = try PersonalSpace.Batch(outgoing) }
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

    #if targetEnvironment(simulator)
    private var speechServer = "http://127.0.0.1:8787"

    func configureSpeech(server: String, token: String) throws {
        guard URLComponents(string: server)?.host == "127.0.0.1" else { throw WalkError("Use loopback.") }
        try KeychainTokens().save(token, for: server)
        speechServer = server
    }

    func simulatorTranscript(_ file: URL) async throws -> String {
        let token = try KeychainTokens().read(for: speechServer)
        return try await SimulatorSpeech(server: speechServer, token: token).simulatorTranscript(file)
    }
    #endif

    // The durable account boundary is a DID. Handles and hosting addresses
    // can both change independently during an offline walk.
    @Published private(set) var syncing = false
    var account: String? { (try? ATAuth.restore(did: server))?.handle }
    private var space: PersonalSpace {
        get throws {
            guard !server.isEmpty else { throw WalkError("Sign in first.") }
            return try PersonalSpace(auth: ATAuth.restore(did: server))
        }
    }

    private func checkSwitch(to did: String, keepPending: Bool = false) throws {
        if did == server { return }
        guard !isUploading, keepPending || pending.isEmpty else { throw WalkError("Sync your waiting answers first.") }
        guard staged.isEmpty else { throw WalkError("End this walk first.") }
        if let draft, !draft.clips.isEmpty || !draft.text.isEmpty {
            throw WalkError("Finish this answer first.")
        }
    }

    func signOut(keepPending: Bool = false) throws {
        guard !syncing, !server.isEmpty else { return }
        try checkSwitch(to: "", keepPending: keepPending)
        try ATAuth.forget(did: server)
        try load(database(), "")
        cacheConflict = false
        uploadProblem = nil
    }

    func connect(_ auth: ATAuth) async throws {
        guard !syncing, !isUploading else { throw WalkError("Wait for sync to finish.") }
        guard server.isEmpty || server == auth.did else {
            throw WalkError("Sign out before changing accounts.")
        }
        try checkSwitch(to: auth.did)
        syncing = true
        defer { syncing = false }
        let remote = PersonalSpace(auth: auth)
        try await remote.connect()
        let data = try await remote.snapshot()
        try checkSwitch(to: auth.did)
        try cache(data, for: auth.did)
        uploadProblem = nil
    }

    func sync() async throws {
        guard !syncing else { return }
        syncing = true
        defer { syncing = false }
        let remote = try space
        // Always pull first. A conflicting offline walk must not block
        // receiving new prompts or read receipts for unrelated questions.
        let data = try await remote.snapshot()
        guard server == remote.did else { throw CancellationError() }
        try cache(data, for: server)
        try await upload()
    }

    private func cache(_ data: SpaceSnapshot, for did: String) throws {
        let db = try database()
        let names = Set(data.cards.map(\.notebook)).sorted()
        let previous: [Card] = try db.run("SELECT json FROM cards WHERE server=?", did).map(decode)
        let cached = Dictionary(uniqueKeysWithValues: previous.map { ($0.id, $0) })
        // A third-party client could reuse an ID with different content.
        // Isolate just those questions and preserve local references to them.
        let conflicts = Set(data.cards.filter { cached[$0.id]?.sameSource(as: $0) == false }.map(\.id))
        let active = Set(data.cards.map(\.id)).subtracting(conflicts)
        var changed = !conflicts.isEmpty
        try db.transaction {
            for var card in previous where !active.contains(card.id) {
                // Retain the prompt for drafts, history and saved recordings.
                card.resolved = true
                try db.run("UPDATE cards SET json=? WHERE server=? AND id=?", json(card), did, card.id)
            }
            for card in data.cards where active.contains(card.id) {
                try db.run("INSERT INTO cards VALUES (?,?,?) ON CONFLICT(server,id) DO UPDATE SET json=excluded.json",
                           did, card.id, json(card))
            }
            for answer in data.attempts where active.contains(answer.cardId) {
                if let prior = try db.run("SELECT json FROM attempts WHERE server=? AND id=?", did, answer.id).first {
                    if try decode(prior) != answer { changed = true }
                } else {
                    let result = try db.run("INSERT OR IGNORE INTO attempts VALUES (?,?,?,0) RETURNING id",
                                            did, answer.id, json(answer))
                    if result.isEmpty { changed = true }
                }
            }
            try db.run("INSERT OR REPLACE INTO settings VALUES (?,?)", "notebooks:" + did, json(names))
            try db.run("INSERT OR REPLACE INTO settings VALUES (?,?)", "sync:" + did, Date.now.ISO8601Format())
        }
        try load(db, did)
        cacheConflict = changed
    }

    @discardableResult
    func upload() async throws -> Int {
        if let uploadTask { return try await uploadTask.value }
        guard !pending.isEmpty else { return 0 }
        let job = Task {
            defer { uploadTask = nil; isUploading = false }
            do {
                let count = try await drainOutbox(to: space)
                uploadProblem = nil
                return count
            } catch {
                let status = (error as? ATError)?.status ?? 0
                let retry = error is URLError || error is CancellationError ||
                    [408, 425, 429].contains(status) || (500...599).contains(status)
                uploadProblem = retry ? nil : error.localizedDescription
                throw error
            }
        }
        isUploading = true
        uploadTask = job
        return try await job.value
    }

    private func drainOutbox(to remote: PersonalSpace) async throws -> Int {
        var sent = 0
        var tried = Set<String>()
        var issue: Error?
        while !pending.isSubset(of: tried) {
            let batch = attempts.filter { isPending($0) && !tried.contains($0.id) }
            guard !batch.isEmpty else { throw WalkError("Reopen local storage.") }
            var walks = Dictionary(grouping: batch, by: \.sessionId)
            for attempt in batch {
                guard let walk = walks.removeValue(forKey: attempt.sessionId) else { continue }
                let ids = walk.map(\.id)
                tried.formUnion(ids)
                do { try await remote.sendWalk(walk, matching: cards) }
                catch let conflict as WalkError {
                    issue = issue ?? conflict
                    continue
                }
                guard server == remote.did else { throw CancellationError() }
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
        if let issue { throw issue }
        return sent
    }
}
