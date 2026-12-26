import AVFAudio
import Foundation
import Observation

struct Shelf: Hashable, Identifiable {
    let name: String
    let sample: Bool
    let threadID: String?
    var id: Self { self }
    var label: String { sample ? name + " · Demo" : name }
    init(_ card: Card) { name = card.notebook; sample = card.sample; threadID = card.threadId }
}

@MainActor @Observable
final class Walk {
    let store: WalkStore
    let recorder = VoiceRecorder()
    var player: AVAudioPlayer?
    private(set) var queue: [Card] = []
    private(set) var shelf = Shelf(Card.samples[0])
    private(set) var session = ""
    private(set) var total = 0
    var saved: Int { held.count }
    var held: [Attempt] { store.held.filter { $0.sessionId == session } }
    var answers: [Attempt] { store.attempts.filter { $0.sessionId == session } }
    var interruptedURL: URL?
    var started: Date?
    var busy: String?
    var draft: Draft?
    var warning: String?
    var playing = false
    var recognition: Task<String, Error>?
    var playbackTask: Task<Void, Never>?

    var card: Card? { queue.first }
    var inProgress: Bool { busy != nil || started != nil }
    var hasDraft: Bool { draft?.recordingURL != nil || draft?.text.isEmpty == false }
    var controls: recall_Controls {
        let input = recall_Capture(busy: busy != nil, live: started != nil,
                                     has_audio: draft?.recordingURL != nil && draft?.transcribed == false,
                                     has_text: draft?.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty == false)
        let choices = recall_controls(input)
        precondition(blood_last_trap_code() == 0)
        return choices
    }

    init(store: WalkStore) {
        self.store = store
        configureRecorder()
        restore()
    }

    var available: [Card] {
        let answered = Set(store.attempts.map(\.cardId))
        let staged = Set(store.held.map(\.cardId))
        let deferred = Set(store.recordings.map(\.cardId))
        return store.cards.filter {
            !deferred.contains($0.id) && !staged.contains($0.id) && $0.resolved != true
                && ($0.threadId == nil || !answered.contains($0.id))
        }
    }

    func lookup(_ id: String) -> Card? { store.cards.first { $0.id == id } }

    func source(_ shelf: Shelf) -> String {
        guard let id = shelf.threadID else { return shelf.label }
        let siblings = Set(store.cards.filter { $0.notebook == shelf.name }.compactMap(\.threadId))
        guard siblings.count > 1 || store.cards.contains(where: { $0.notebook == shelf.name && $0.threadId == nil }) else { return shelf.label }
        var length = 6
        while length < id.count && siblings.contains(where: { $0 != id && $0.suffix(length) == id.suffix(length) }) {
            length += 1
        }
        return shelf.label + " · " + id.suffix(length)
    }

    // A blank draft is a durable cursor. The final answer can be held for
    // review with no cursor, including after iOS has terminated the process.
    func restore() {
        guard !inProgress, store.loadError == nil else { return }
        stopPlayback()
        warning = nil
        draft = store.draft
        if let draft, let current = lookup(draft.cardId) {
            session = draft.sessionId
            shelf = Shelf(current)
            let ids = draft.remaining ?? [current.id]
            let open = Dictionary(uniqueKeysWithValues: available.map { ($0.id, $0) })
            queue = [current] + ids.filter { $0 != current.id }.compactMap { open[$0] }
            total = draft.walkSize ?? queue.count
            if !hasDraft && open[current.id] == nil { refreshAfterSync() }
        } else if let last = store.held.last {
            session = last.sessionId
            if let item = lookup(last.cardId) { shelf = Shelf(item) }
            queue = []
        } else if let first = available.first(where: { $0.threadId != nil }) ?? available.first ?? store.cards.first {
            begin(Shelf(first))
        } else {
            queue = []
        }
    }

    func begin(_ selection: Shelf) {
        guard !inProgress, !hasDraft, store.held.isEmpty else { return }
        let deck = available.filter { Shelf($0) == selection }

        let size = Int(recall_limit(UInt64(deck.count)))
        precondition(blood_last_trap_code() == 0)
        let planned = selection.threadID == nil ? plan(deck, capacity: size) : Array(deck.prefix(size))
        select(planned, sessionID: UUID().uuidString, selection: selection)
    }

    private func plan(_ deck: [Card], capacity: Int) -> [Card] {
        var last = [String: UInt64]()
        for (i, answer) in store.attempts.enumerated() { last[answer.cardId] = UInt64(i + 1) }
        guard capacity > 0 else { return [] }
        let ranks = deck.map { last[$0.id, default: 0] }
        var order = [UInt64](repeating: 0, count: capacity)
        let count = recall_plan(ranks, ranks.count, UInt64(store.attempts.count), &order, order.count)
        precondition(blood_last_trap_code() == 0)
        return order.prefix(Int(count)).map { deck[Int($0)] }
    }

    // Keep the current walk intact. A single-question preview can shuffle
    // within its topic, but never into a different thread or a demo.
    var canShuffle: Bool {
        guard !hasDraft, !inProgress, held.isEmpty, let card else { return false }
        let choices = queue.count > 1 ? queue : available
        return choices.contains { Shelf($0) == shelf && $0.id != card.id }
    }

    func shuffle() {
        guard canShuffle, let current = card else { return }
        let choices = queue.count > 1 ? queue : available.filter { Shelf($0) == shelf }
        guard let next = choices.filter({ $0.id != current.id && Shelf($0) == shelf }).randomElement() else { return }
        let rest = queue.count > 1 ? queue.filter { $0.id != next.id }.shuffled() : []
        select([next] + rest, sessionID: session, selection: shelf)
    }

    func choose(_ item: Card) {
        guard !inProgress, !hasDraft, available.contains(item),
              held.isEmpty || shelf.sample == item.sample else { return }
        // Picking a single demo from another topic should not append the
        // previous topic’s queue. Keep a walk together once it has answers.
        let sameQueue = item.sample ? shelf == Shelf(item) : !shelf.sample
        let continuing = !held.isEmpty || (card != nil && sameQueue)
        let rest = continuing ? queue.filter { $0.id != item.id } : []
        select([item] + rest, sessionID: continuing ? session : UUID().uuidString, selection: Shelf(item))
    }

    private func select(_ cards: [Card], sessionID: String, selection: Shelf) {
        let next = cards.first.map {
            Draft(cardId: $0.id, sessionId: sessionID, remaining: cards.map(\.id), walkSize: cards.count)
        }
        guard persist(next) else { return }
        session = sessionID
        shelf = selection
        total = cards.count
        queue = cards
    }

    @discardableResult
    func persist(_ next: Draft?) -> Bool {
        do {
            try store.saveDraft(next)
            draft = next
            warning = nil
            return true
        } catch {
            warning = "Couldn’t save locally. " + error.localizedDescription
            return false
        }
    }

    func edit(_ text: String) {
        guard controls.edit, var next = draft else { return }
        next.text = text
        if !persist(next) { draft = next }
    }

    func advance(saving: Bool) {
        guard let draft, saving ? controls.save : controls.skip && !hasDraft else { return }
        moveOn { next in
            if saving { _ = try store.stage(draft, next: next) }
            else { try store.saveDraft(next) }
        }
    }

    func keepForLater() {
        guard controls.retry, draft == store.draft else { return }
        moveOn { try store.keepRecording(next: $0) }
    }

    private func moveOn(_ commit: (Draft?) throws -> Void) {
        stopPlayback()
        let open = Dictionary(uniqueKeysWithValues: available.map { ($0.id, $0) })
        let rest = queue.dropFirst().compactMap { open[$0.id] }
        let next = rest.first.map {
            Draft(cardId: $0.id, sessionId: session, remaining: rest.map(\.id), walkSize: total)
        }
        do {
            try commit(next)
            queue = rest
            if let item = rest.first { shelf = Shelf(item) }
            draft = next
            warning = nil
        } catch { warning = error.localizedDescription }
    }

    func review() {
        guard !hasDraft, !inProgress, persist(nil) else { return }
        queue = []
    }

    func finish() {
        guard !inProgress, !hasDraft, !held.isEmpty else { return }
        do {
            try store.release(session)
            draft = nil
            queue = []
            warning = nil
        } catch { warning = error.localizedDescription }
    }

    func refreshAfterSync() {
        guard !hasDraft, !inProgress else { return }
        let items = available
        if store.held.isEmpty, let first = items.first(where: { !$0.sample && store.subscriptions.contains($0.notebook) }),
           shelf.sample || card == nil || !items.contains(where: { $0.id == card?.id }) {
            begin(Shelf(items.first(where: { $0.threadId != nil && store.subscriptions.contains($0.notebook) }) ?? first))
        } else if card != nil {
            let byID = Dictionary(uniqueKeysWithValues: items.map { ($0.id, $0) })
            let rest = queue.compactMap { byID[$0.id] }
            select(rest, sessionID: session, selection: rest.first.map(Shelf.init) ?? shelf)
        }
    }
}
