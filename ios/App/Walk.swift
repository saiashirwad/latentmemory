import AVFAudio
import Foundation
import Observation

extension Card {
    static let samples: [Card] = [
        ("pin", "What does Pin protect in Rust, and when would moving a value break something?"),
        ("drop", "When does Rust call Drop? Walk through an example with two resources."),
        ("borrow", "How would you explain borrowing to someone who has only used a garbage collector?")
    ].map { Card(id: "demo-" + $0.0, notebook: "Rust", prompt: $0.1, context: "", createdAt: "") }

    var sample: Bool { id.hasPrefix("demo-") }
}

struct Shelf: Hashable, Identifiable {
    let name: String
    let sample: Bool
    var id: Self { self }
    var label: String { sample ? "Rust · Demo" : name }
    init(_ card: Card) { name = card.notebook; sample = card.sample }
}

@MainActor @Observable
final class Walk {
    let store: WalkStore
    private let recorder = VoiceRecorder()
    private var player: AVAudioPlayer?
    private(set) var queue: [Card] = []
    private(set) var shelf = Shelf(Card.samples[0])
    private(set) var session = ""
    private(set) var total = 0
    private(set) var saved = 0
    private(set) var started: Date?
    private(set) var busy: String?
    private(set) var draft: Draft?
    var warning: String?
    var playing = false
    private var recognition: Task<String, Error>?
    private var playbackTask: Task<Void, Never>?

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
        recorder.onInterruption = { [weak self] in
            self?.started = nil
            self?.warning = "Recording paused by iOS. Play what was saved or retry transcription."
        }
        restore()
    }

    // Reconstruct the session from the current draft and immutable attempts.
    func restore(prefer: Shelf? = nil) {
        guard store.loadError == nil, let first = store.cards.first else { return }
        let active = store.cards.first { $0.id == store.draft?.cardId }
        begin(active.map(Shelf.init) ?? prefer ?? Shelf(first), resume: store.draft)
    }

    func begin(_ selection: Shelf, resume: Draft? = nil) {
        guard !inProgress else { return }
        if resume == nil {
            guard !hasDraft, persist(nil) else { return }
        }
        let deck = store.cards.filter { Shelf($0) == selection }
        session = resume?.sessionId ?? UUID().uuidString
        shelf = selection
        saved = store.attempts.filter { $0.sessionId == session }.count
        if let resume, let ids = resume.remaining, ids.first == resume.cardId {
            let cards = Dictionary(uniqueKeysWithValues: deck.map { ($0.id, $0) })
            queue = ids.compactMap { cards[$0] }
            total = resume.walkSize ?? queue.count
        } else {
            let baseline = store.attempts.firstIndex { $0.sessionId == session } ?? store.attempts.count
            var last = [String: UInt64]()
            for (i, answer) in store.attempts.enumerated() { last[answer.cardId] = UInt64(i + 1) }
            let ranks = deck.map { last[$0.id, default: 0] }
            total = Int(recall_limit(UInt64(deck.count)))
            precondition(blood_last_trap_code() == 0)
            var order = [UInt64](repeating: 0, count: total)
            let count = recall_plan(ranks, ranks.count, UInt64(baseline), &order, order.count)
            precondition(blood_last_trap_code() == 0)
            queue = order.prefix(Int(count)).map { deck[Int($0)] }
            if let resume, let current = deck.first(where: { $0.id == resume.cardId }) {
                queue.removeAll { $0.id == current.id }
                queue.insert(current, at: 0)
                queue = Array(queue.prefix(max(Int(count), 1)))
            }
        }
        draft = resume ?? nextDraft()
        warning = nil
    }

    private func nextDraft() -> Draft? {
        card.map { Draft(cardId: $0.id, sessionId: session, remaining: queue.map(\.id), walkSize: total) }
    }

    private func persist(_ next: Draft?) -> Bool {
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
        // Even if the disk fills up, keep the unsaved text visible for copying.
        if !persist(next) { draft = next }
    }

    func advance(saving: Bool) {
        guard let draft, saving ? controls.save : controls.skip && draft.recordingURL == nil else { return }
        stopPlayback()
        do {
            if saving {
                try store.submit(draft)
                saved += 1
            } else {
                try store.saveDraft(nil)
            }
            moveOn()
        } catch {
            warning = error.localizedDescription
        }
    }

    private func moveOn() {
        queue.removeFirst()
        draft = nextDraft()
        if draft != nil { _ = persist(draft) }
        else { warning = nil }
    }

    func keepForLater() {
        guard controls.retry, draft == store.draft else { return }
        stopPlayback()
        do {
            try store.keepRecording()
            moveOn()
        } catch { warning = error.localizedDescription }
    }

    func finish() {
        guard !hasDraft, !inProgress, persist(nil) else { return }
        queue = []
    }

    func discard(audioOnly: Bool) {
        guard !inProgress, var next = draft else { return }
        stopPlayback()
        if !audioOnly { next.text = "" }
        next.recordedAt = nil
        next.recordingURL = nil
        next.transcribed = false
        _ = persist(next)
    }

    func start() async {
        guard controls.record, var next = draft, next.recordingURL == nil else { return }
        busy = "Starting microphone…"
        defer { busy = nil }
        let original = next
        do {
            let url = try store.newRecordingURL()
            next.recordedAt = Date.now.ISO8601Format()
            next.recordingURL = url
            next.transcribed = false
            guard persist(next) else { return }
            try await recorder.start(url: url)
            started = .now
        } catch {
            if persist(original) { warning = error.localizedDescription }
        }
    }

    func stop() async {
        guard controls.stop else { return }
        started = nil
        do { try recorder.stop() } catch { warning = error.localizedDescription; return }
        await transcribe()
    }

    func transcribe() async {
        guard controls.retry, var next = draft, let url = next.recordingURL else { return }
        stopPlayback()
        warning = nil
        #if targetEnvironment(simulator)
        busy = "Transcribing on this Mac…"
        let job = Task { try await store.simulatorTranscript(url) }
        #else
        busy = "Preparing speech model…"
        let job = Task { [recorder, weak self] in
            try await recorder.transcribe(url: url) { [weak self] in
                if !Task.isCancelled { self?.busy = "Transcribing on device…" }
            }
        }
        #endif
        recognition = job
        defer { busy = nil; recognition = nil }
        do {
            let result = try await job.value
            next.text += (next.text.isEmpty ? "" : "\n") + result
            next.transcribed = true
            _ = persist(next)
        } catch {
            warning = job.isCancelled ? "Recording kept. You can retry later." :
                error.localizedDescription + " The recording is still here."
        }
    }

    var canCancel: Bool { recognition != nil }
    func cancelTranscription() { recognition?.cancel() }

    func togglePlayback() {
        guard let url = draft?.recordingURL, !inProgress else { return }
        if playing { stopPlayback(); return }
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback)
            let audio = try AVAudioPlayer(contentsOf: url)
            guard audio.play() else { throw WalkError("Couldn’t play the recording.") }
            player = audio
            playing = true
            playbackTask = Task { [weak self] in
                try? await Task.sleep(for: .seconds(audio.duration))
                if !Task.isCancelled { self?.stopPlayback() }
            }
        } catch {
            warning = error.localizedDescription
        }
    }

    func stopPlayback() {
        playbackTask?.cancel()
        guard let player else { return }
        player.stop()
        self.player = nil
        playing = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
