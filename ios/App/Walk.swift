import AVFAudio
import Foundation
import Observation

extension Card {
    static let samples: [Card] = [
        demo("pin", "Rust", "What does Pin protect in Rust, and when would moving a value break something?"),
        demo("drop", "Rust", "When does Rust call Drop? Walk through an example with two resources."),
        demo("borrow", "Rust", "How would you explain borrowing to someone who has only used a garbage collector?"),

        demo("seat", "System design", "Two people tap the last seat at once. Who gets it?",
             reason: "Walk me through both requests. At what exact step does one of them lose?"),
        demo("payment", "System design", "The bank took the money. Your server timed out. What happens when the buyer tries again?",
             reason: "The buyer has switched phones. How would you tell a retry from a second purchase?"),
        demo("gate", "System design", "Two gates scan copies of the same ticket while the venue is offline. What can you still guarantee?",
             reason: "People are waiting outside. Which risk would you accept, and what would you tell the staff?"),

        demo("interrupt", "Thinking aloud", "When should your agent interrupt you instead of saving a question for your walk?",
             reason: "Think of the last time an agent broke your concentration. What could it safely have done on its own?"),
        demo("maybe", "Thinking aloud", "You floated three ideas on a walk. How should your agent know which one to build?",
             reason: "What would you say differently if you were still exploring?"),
        demo("return", "Thinking aloud", "What’s one idea you keep meaning to come back to?",
             reason: "What would you want to find on your desk tomorrow to make it easy to pick up again?")
    ]

    private static func demo(_ id: String, _ notebook: String, _ prompt: String, reason: String? = nil) -> Card {
        Card(id: "demo-" + id, notebook: notebook, prompt: prompt, createdAt: "", reason: reason)
    }

    var sample: Bool { id.hasPrefix("demo-") }
}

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

    func choose(_ item: Card) {
        guard !inProgress, !hasDraft, available.contains(item),
              held.isEmpty || shelf.sample == item.sample else { return }
        let continuing = !held.isEmpty || (card != nil && shelf.sample == item.sample)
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
