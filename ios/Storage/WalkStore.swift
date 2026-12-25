import Combine
import Foundation

struct Card: Codable, Equatable, Identifiable {
    let id, notebook, prompt, context, createdAt: String
}

struct Attempt: Codable, Equatable, Identifiable {
    let id, sessionId, cardId, transcript, createdAt: String
}

struct Draft: Codable, Equatable {
    let cardId, sessionId: String
    var text = ""
    var recordingURL: URL?
    var transcribed = false
    var recordedAt: String?
    var remaining: [String]?
    var walkSize: Int?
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
    var pendingCount: Int { pending.count }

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
        let queue = try db.run("SELECT id FROM attempts WHERE server=? AND pending=1", origin)
        func restore(_ data: String) throws -> Draft {
            var item: Draft = try decode(data)
            if let file = item.recordingURL {
                // iOS can move the app container between launches.
                item.recordingURL = directory.appending(path: file.lastPathComponent)
            }
            return item
        }
        let current = try db.run("SELECT json FROM drafts WHERE server=?", origin).first.map(restore)
        let clips = try db.run("SELECT json FROM recordings WHERE server IN ('',?) ORDER BY rowid", origin).map(restore)
        let chosen = try db.run("SELECT value FROM settings WHERE key=?", "notebooks:" + origin).first
        let names: [String] = try chosen.map(decode) ?? library.map(\.notebook)
        let timestamp = try db.run("SELECT value FROM settings WHERE key=?", "sync:" + origin).first
        if origin != server {
            try db.run("INSERT OR REPLACE INTO settings VALUES ('server',?)", origin)
        }
        server = origin
        subscriptions = Set(names)
        lastSync = timestamp.flatMap { try? Date($0, strategy: .iso8601) }
        cards = library + demoCards
        attempts = history
        pending = Set(queue)
        recordings = clips
        draft = current
    }

    func newRecordingURL() throws -> URL {
        _ = try database()
        return directory.appending(path: UUID().uuidString + ".caf")
    }

    private func replaceDraft(_ next: Draft?) {
        let old = draft?.recordingURL
        draft = next
        if let old, old != next?.recordingURL, old.pathExtension == "caf" {
            try? FileManager.default.removeItem(at: old)
        }
    }

    func saveDraft(_ next: Draft?) throws {
        let db = try database()
        if let next {
            guard cards.contains(where: { $0.id == next.cardId }) else { throw WalkError("This card isn't available.") }
            if let file = next.recordingURL,
               file.path != directory.appending(path: file.lastPathComponent).path || file.pathExtension != "caf" {
                throw WalkError("Choose a local recording.")
            }
            try db.run("INSERT OR REPLACE INTO drafts VALUES (?,?)", server, json(next))
        } else {
            try db.run("DELETE FROM drafts WHERE server=?", server)
        }
        replaceDraft(next)
    }

    // Move the pointer, never the audio file. A crash leaves exactly one owner.
    func keepRecording() throws {
        let db = try database()
        guard var clip = draft, let file = clip.recordingURL, !clip.transcribed,
              FileManager.default.fileExists(atPath: file.path) else {
            throw WalkError("No recording found. You can still type an answer.")
        }
        clip.remaining = [clip.cardId]
        clip.walkSize = 1
        let demo = demoCards.contains { $0.id == clip.cardId }
        try db.transaction {
            try db.run("INSERT INTO recordings VALUES (?,?,?)", demo ? "" : server, file.lastPathComponent, json(clip))
            try db.run("DELETE FROM drafts WHERE server=?", server)
        }
        recordings.append(clip)
        draft = nil
    }

    func reopen(_ clip: Draft) throws {
        let db = try database()
        guard let file = clip.recordingURL, let i = recordings.firstIndex(of: clip),
              draft?.recordingURL == nil, draft?.text.isEmpty != false else {
            throw WalkError("Finish your current answer first.")
        }
        try db.transaction {
            try db.run("INSERT OR REPLACE INTO drafts VALUES (?,?)", server, json(clip))
            try db.run("DELETE FROM recordings WHERE file=?", file.lastPathComponent)
        }
        recordings.remove(at: i)
        draft = clip
    }

    @discardableResult
    func submit(_ answer: Draft) throws -> Attempt {
        let db = try database()
        guard answer.recordingURL == draft?.recordingURL else {
            throw WalkError("The recording changed. Open the current draft before saving.")
        }
        guard answer.recordingURL == nil || answer.transcribed else {
            throw WalkError("Transcribe or discard the recording before saving.")
        }
        guard !answer.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              !answer.text.contains("\0"), !answer.sessionId.isEmpty else { throw WalkError("Enter an answer first.") }
        guard cards.contains(where: { $0.id == answer.cardId }),
              draft == nil || (draft?.cardId == answer.cardId && draft?.sessionId == answer.sessionId)
        else { throw WalkError("Open the current draft before submitting.") }

        let attempt = Attempt(id: UUID().uuidString, sessionId: answer.sessionId, cardId: answer.cardId,
                              transcript: answer.text, createdAt: answer.recordedAt ?? Date.now.ISO8601Format())
        let demo = demoCards.contains(where: { $0.id == answer.cardId })
        try db.transaction {
            try db.run("INSERT INTO attempts VALUES (?,?,?,?)", demo ? "" : server, attempt.id, json(attempt), demo ? "0" : "1")
            try db.run("DELETE FROM drafts WHERE server=?", server)
        }
        attempts.append(attempt)
        if !demo { pending.insert(attempt.id) }
        replaceDraft(nil)
        return attempt
    }

    func configure(server address: String, token raw: String) throws {
        let db = try database()
        let origin = try MacSync.origin(address)
        if origin != server, let draft, draft.recordingURL != nil || !draft.text.isEmpty {
            throw WalkError("Save or discard the current answer before switching Macs.")
        }
        let token = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if token.isEmpty {
            _ = try tokens.read(for: origin)
        } else {
            guard token.utf8.allSatisfy({ (33...126).contains($0) }) else { throw WalkError("Check the Mac token.") }
            try tokens.save(token, for: origin)
        }
        if origin != server { try load(db, origin) }
    }

    private func connection() throws -> MacSync {
        guard !server.isEmpty else { throw WalkError("Connect your Mac first.") }
        return try MacSync(server: server, token: tokens.read(for: server))
    }

    #if targetEnvironment(simulator)
    func simulatorTranscript(_ file: URL) async throws -> String {
        let origin = URLComponents(string: server)?.host == "127.0.0.1" ? server : "http://127.0.0.1:8787"
        let client = MacSync(server: origin, token: try tokens.read(for: origin))
        return try await client.simulatorTranscript(file)
    }
    #endif

    private func index(_ client: MacSync) async throws -> [Notebook] {
        struct Index: Decodable { let notebooks: [Notebook] }
        let data = try await client.request("notebooks")
        return try JSONDecoder().decode(Index.self, from: data).notebooks
    }

    func pair(_ invitation: MacInvitation) async throws -> [Notebook] {
        let prior = server
        if prior != invitation.server, let draft, draft.recordingURL != nil || !draft.text.isEmpty {
            throw WalkError("Finish your current answer before switching Macs.")
        }
        let client = try await invitation.exchange()
        let books = try await index(client)
        guard prior == server else { throw CancellationError() }
        try configure(server: client.server, token: client.token)
        return books
    }

    func notebooks() async throws -> [Notebook] {
        let client = try connection()
        let books = try await index(client)
        guard server == client.server else { throw CancellationError() }
        return books
    }

    func sync(_ names: Set<String>) async throws -> Int {
        let prior = server
        let count = try await upload()
        guard prior == server else { throw CancellationError() }
        // Even a sync with zero selected notebooks should verify connectivity.
        if names.isEmpty { _ = try await notebooks() }
        try await download(names.sorted())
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
        struct Page: Decodable { let cards: [Card] }
        let client = try connection()
        var updates: [Card] = []
        for name in names {
            let data = try await client.request("cards", notebook: name)
            let page = try JSONDecoder().decode(Page.self, from: data)
            guard page.cards.allSatisfy({ card in
                card.notebook == name && !card.id.isEmpty && !card.id.contains("\0")
                    && !demoCards.contains(where: { $0.id == card.id })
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
        struct Ack: Decodable { let id: String }
        if pending.isEmpty { return 0 }
        let client = try connection()
        let batch = attempts.filter { pending.contains($0.id) }
        for attempt in batch {
            let data = try await client.request("attempts", body: JSONEncoder().encode(attempt))
            guard server == client.server else { throw CancellationError() }
            guard try JSONDecoder().decode(Ack.self, from: data).id == attempt.id else {
                throw WalkError("The Mac hasn't confirmed this answer. Try sending again.")
            }
            try database().run("UPDATE attempts SET pending=0 WHERE server=? AND id=?", server, attempt.id)
            pending.remove(attempt.id)
        }
        return batch.count
    }
}
