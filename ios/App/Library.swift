import SwiftUI

struct HistoryView: View {
    @ObservedObject var store: WalkStore
    let walk: Walk
    @State private var problem: String?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let cards = Dictionary(uniqueKeysWithValues: store.cards.map { ($0.id, $0) })
        let sessions = Dictionary(grouping: store.attempts, by: \.sessionId)
        let latest = store.attempts.reversed().filter { $0.id == sessions[$0.sessionId]?.last?.id }
        NavigationStack {
            List {
                Group {
                    if !store.recordings.isEmpty {
                        Section {
                            ForEach(store.recordings, id: \.recordingURL) { clip in
                                Button {
                                    do {
                                        try store.reopen(clip)
                                        walk.restore()
                                        dismiss()
                                    } catch { problem = error.localizedDescription }
                                } label: {
                                    VStack(alignment: .leading, spacing: 6) {
                                        if let card = cards[clip.cardId] {
                                            Text(walk.source(Shelf(card))).font(.footnote).foregroundStyle(Color.mist)
                                        }
                                        Label(cards[clip.cardId]?.prompt ?? "Recording", systemImage: "waveform")
                                    }
                                }.disabled(walk.hasDraft || !store.held.isEmpty)
                            }
                        } header: {
                            Text("Recordings to transcribe")
                        } footer: {
                            if let problem { Text(problem) }
                            else if walk.hasDraft { Text("Finish your current answer before opening a recording.") }
                            else if !store.held.isEmpty { Text("End this walk to reopen a recording.") }
                        }
                    }
                    ForEach(latest) { last in
                        Section {
                            ForEach(sessions[last.sessionId] ?? []) { attempt in
                                let card = cards[attempt.cardId]
                                VStack(alignment: .leading, spacing: 12) {
                                    Text(card.map { walk.source(Shelf($0)) } ?? "Notebook").foregroundStyle(Color.mintLeaf).font(.caption)
                                    Text(card?.prompt ?? "Question").font(.outfit(20, 520))
                                    Text(verbatim: attempt.transcript).textSelection(.enabled)
                                    if let reference = card?.answer {
                                        StudyDisclosure(kind: .reference, source: reference)
                                    }
                                    if let card, !card.sample {
                                        Text(status(attempt, card)).font(.footnote).foregroundStyle(Color.mist)
                                    }
                                }.padding(.vertical, 8)
                            }
                        } header: {
                            if let date = try? Date(last.createdAt, strategy: .iso8601) {
                                Text(date.formatted(date: .abbreviated, time: .shortened))
                            }
                        }
                    }
                }.listRowBackground(Color.dock)
            }
            .scrollContentBackground(.hidden)
            .background(Color.lagoonSheet)
            .overlay {
                if latest.isEmpty && store.recordings.isEmpty {
                    ContentUnavailableView("No answers yet", systemImage: "clock")
                }
            }
            .navigationTitle("Answer history")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
        }
    }

    private func status(_ attempt: Attempt, _ card: Card) -> String {
        if store.held.contains(attempt) { return "In this walk" }
        if store.isPending(attempt) { return "Waiting to sync" }
        return card.readAt == nil ? "Synced to Space" : "Read by agent"
    }
}
