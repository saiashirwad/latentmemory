import Foundation

/// Only the authenticated account's own personal Space. There is deliberately
/// no com.atproto.repo fallback, even on a server without Spaces support.
struct PersonalSpace {
    static let type = "app.latentmemory.library"
    static let collection = "app.latentmemory.entry"
    static let policy = "com.atproto.personalspace.policy"
    let auth: ATAuth
    var did: String { auth.did }
    var uri: String { "at:space/\(did)/\(Self.type)/personal" }

    private func verify() async throws {
        struct Space: Decodable { let space: String; let policy: [String: String] }
        let data = try await auth.request("com.atproto.space.getSpace", query: ["space": uri])
        let view = try JSONDecoder().decode(Space.self, from: data)
        guard view.space == uri, view.policy["$type"] == Self.policy else {
            throw WalkError("This Space isn’t personal. Sync stopped.")
        }
    }

    /// Creation is an explicit part of connecting an account. If the user
    /// deletes their Space later, a queued walk must never recreate it.
    func connect() async throws {
        do { try await verify() }
        catch let error as ATError where error.code == "SpaceNotFound" {
            let data = try JSONSerialization.data(withJSONObject: [
                "spaceType": Self.type, "skey": "personal", "policy": ["$type": Self.policy]
            ])
            do { _ = try await auth.request("com.atproto.space.createSpace", body: data) }
            catch let creation as ATError where creation.code == "SpaceAlreadyExists" {}
            try await verify()
        }
    }

    func snapshot() async throws -> SpaceSnapshot {
        struct Page: Decodable {
            let records: [SpaceRecord]
            let cursor: String?
        }
        try await verify()
        var params = ["space": uri, "repo": did, "collection": Self.collection, "limit": "100"]
        var seen = Set<String>()
        var records = [SpaceRecord]()
        repeat {
            let data: Data
            do { data = try await auth.request("com.atproto.space.listRecords", query: params) }
            catch let error as ATError where error.code == "RepoNotFound" && records.isEmpty {
                // A newly created Space has no repo until its first write.
                break
            }
            let page = try JSONDecoder().decode(Page.self, from: data)
            records.append(contentsOf: page.records)
            guard let cursor = page.cursor else { break }
            guard seen.insert(cursor).inserted else { throw WalkError("The server repeated a page.") }
            params["cursor"] = cursor
        } while true
        return try SpaceSnapshot(records)
    }

    struct Batch: Codable, Equatable {
        let type: String
        let kind: String
        let id: String
        let attempts: [Attempt]
        enum CodingKeys: String, CodingKey { case type = "$type", kind, id, attempts }

        init(_ answers: [Attempt]) throws {
            guard let session = answers.first?.sessionId, UUID(uuidString: session) != nil,
                  answers.allSatisfy({ $0.sessionId == session && !$0.cardId.hasPrefix("demo-") }) else {
                throw WalkError("Check the questions in this walk.")
            }
            type = PersonalSpace.collection
            kind = "walks"
            id = session
            attempts = answers
            // Keep space for the XRPC envelope and CBOR encoding overhead.
            guard try JSONEncoder().encode(self).count <= 960 * 1024 else {
                throw WalkError("This walk exceeds 960 KiB. Shorten an answer before sending.")
            }
        }
    }

    func sendWalk(_ answers: [Attempt], matching cached: [Card]) async throws {
        struct Write: Encodable {
            let space, repo, collection, rkey: String
            let record: Batch
            let validate = false
        }
        struct Ack: Decodable { let uri: String; let cid: String }
        struct Prior: Decodable { let uri: String; let value: Batch }
        let batch = try Batch(answers)
        let key = "walks-" + batch.id
        let target = "\(uri)/\(did)/\(Self.collection)/\(key)"
        let write = Write(space: uri, repo: did, collection: Self.collection, rkey: key, record: batch)
        // A Space can be cleared and recreated under the same DID. Never
        // attach a private reply to a missing or repurposed question.
        let current = try await snapshot()
        let sources = Dictionary(uniqueKeysWithValues: current.cards.map { ($0.id, $0) })
        for answer in batch.attempts {
            guard let source = sources[answer.cardId],
                  let saved = cached.first(where: { $0.id == answer.cardId }),
                  saved.sameSource(as: source) else {
                throw WalkError("A question changed or disappeared. This walk is still on your iPhone.")
            }
        }
        do {
            let data = try await auth.request("com.atproto.space.createRecord", body: JSONEncoder().encode(write))
            let ack = try JSONDecoder().decode(Ack.self, from: data)
            guard ack.uri == target, !ack.cid.isEmpty else { throw WalkError("Couldn’t confirm the walk.") }
        } catch let error as ATError where error.code == "RecordAlreadyExists" {
            // A lost success response must neither duplicate nor replace a walk.
            let data = try await auth.request("com.atproto.space.getRecord", query: [
                "space": uri, "repo": did, "collection": Self.collection, "rkey": key
            ])
            let existing = try JSONDecoder().decode(Prior.self, from: data)
            guard existing.uri == target, existing.value == batch else {
                throw WalkError("A different walk has this ID. Both copies are safe.")
            }
        }
    }
}

struct SpaceRecord: Decodable {
    let collection, rkey: String
    let value: Value

    struct Value: Decodable {
        let type, kind, id: String
        let card: Card?
        let createdAt: String?
        let attempts: [Attempt]?
        let attemptId: String?
        enum CodingKeys: String, CodingKey { case type = "$type", kind, id, createdAt, attempts, attemptId }

        init(from decoder: Decoder) throws {
            let fields = try decoder.container(keyedBy: CodingKeys.self)
            type = try fields.decode(String.self, forKey: .type)
            kind = try fields.decode(String.self, forKey: .kind)
            id = try fields.decode(String.self, forKey: .id)
            card = kind == "cards" || kind == "questions" ? try Card(from: decoder) : nil
            createdAt = try fields.decodeIfPresent(String.self, forKey: .createdAt)
            attempts = try fields.decodeIfPresent([Attempt].self, forKey: .attempts)
            attemptId = try fields.decodeIfPresent(String.self, forKey: .attemptId)
        }
    }
}

/// Project unordered, paginated records into the same views on every phone.
/// Keep evaluator notes out of the local card cache.
struct SpaceSnapshot {
    let cards: [Card]
    let attempts: [Attempt]

    init(_ records: [SpaceRecord]) throws {
        let invalid = WalkError("The Space has inconsistent records. Your offline copy hasn’t changed.")
        var prompts = [String: Card]()
        var walks = [[Attempt]]()
        var seen = Set<String>()
        var receipts = [String: String]()
        var resolutions = [String: String]()
        for record in records {
            let item = record.value
            guard item.type == PersonalSpace.collection, item.type == record.collection,
                  record.rkey == item.kind + "-" + item.id, !item.id.isEmpty,
                  !item.id.contains("\0"), !item.id.hasPrefix("demo-"),
                  seen.insert(record.rkey).inserted else { throw invalid }
            switch item.kind {
            case "cards", "questions":
                guard let card = item.card, prompts[item.id] == nil,
                      !card.notebook.isEmpty, !card.prompt.isEmpty,
                      (card.threadId != nil) == (item.kind == "questions") else { throw invalid }
                prompts[item.id] = card
            case "walks":
                guard let answers = item.attempts, !answers.isEmpty,
                      answers.allSatisfy({ $0.sessionId == item.id }) else { throw invalid }
                walks.append(answers)
            case "receipts":
                guard let time = item.createdAt else { throw invalid }
                receipts[item.id] = time
            case "resolutions":
                guard let answer = item.attemptId else { throw invalid }
                resolutions[item.id] = answer
            default: continue
            }
        }
        var byID = [String: Attempt]()
        for answer in walks.joined() {
            guard prompts[answer.cardId] != nil, !answer.id.isEmpty, !answer.id.contains("\0"),
                  !answer.transcript.isEmpty, byID.updateValue(answer, forKey: answer.id) == nil else { throw invalid }
        }
        for (id, source) in resolutions {
            guard let answer = byID[source], let thread = prompts[id]?.threadId,
                  answer.cardId != id, prompts[answer.cardId]?.threadId == thread else { throw invalid }
        }
        let grouped = Dictionary(grouping: byID.values, by: \.cardId)
        cards = prompts.values.map { prompt in
            var card = prompt
            let replies = grouped[prompt.id] ?? []
            let times = replies.compactMap { receipts[$0.id] }
            card.resolved = card.threadId != nil && (!replies.isEmpty || resolutions[card.id] != nil)
            card.readAt = times.count == replies.count ? times.max() : nil
            return card
        }.sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
        attempts = walks.sorted {
            ($0[0].createdAt, $0[0].sessionId) < ($1[0].createdAt, $1[0].sessionId)
        }.flatMap { $0 }
    }
}
