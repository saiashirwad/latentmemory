import SwiftUI

struct SyncView: View {
    @ObservedObject var store: WalkStore
    let walk: Walk
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""
    @State private var token = ""
    @State private var available: [Notebook]?
    @State private var selected = Set<String>()
    @State private var busy = false
    @State private var changeMac = false
    @State private var message: String?
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            Form {
                if !store.server.isEmpty {
                    Section("Answers") {
                        if store.pendingCount > 0 {
                            Button("Send \(store.pendingCount) saved to this Mac", systemImage: "arrow.up.circle") {
                                run {
                                    let count = try await store.upload()
                                    message = count == 1 ? "1 answer sent." : "\(count) answers sent."
                                }
                            }
                        } else {
                            Label("Nothing waiting to send", systemImage: "checkmark.circle")
                        }
                        Text("Only saved transcripts sync. Demo answers stay here.")
                            .font(.footnote).foregroundStyle(.secondary)
                    }
                }
                if let problem { Text(problem).foregroundStyle(Color.peach) }
                if let message { Text(message).foregroundStyle(Color.mintLeaf) }
                if busy { ProgressView() }

                if store.server.isEmpty || changeMac {
                    Section {
                        TextField("http://100.x.x.x:8787", text: $address)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .accessibilityLabel("Mac address")
                        SecureField("Pairing link or token", text: $token)
                            .textInputAutocapitalization(.never).autocorrectionDisabled()
                            .onChange(of: token) {
                                guard let link = URLComponents(string: token.trimmingCharacters(in: .whitespacesAndNewlines)),
                                      link.scheme == "latentmemory", link.host == "pair",
                                      let url = link.queryItems?.first(where: { $0.name == "server" })?.value,
                                      let key = link.queryItems?.first(where: { $0.name == "token" })?.value else { return }
                                address = url
                                token = key
                            }
                        Button("Connect to Mac") {
                            run {
                                let prior = store.server
                                try store.configure(server: address, token: token)
                                token = ""
                                if store.server != prior { walk.restore() }
                                try await listNotebooks()
                                changeMac = false
                            }
                        }.disabled(address.isEmpty)
                    } header: {
                        Text("Pair a Mac")
                    } footer: {
                        Text("From the project folder on your Mac, run node mac/lm.mjs pair --copy. Paste the link in the token field. Check the address before connecting.")
                    }
                } else {
                    Section {
                        Button("Choose notebooks", systemImage: "books.vertical") {
                            run { try await listNotebooks() }
                        }
                        Button("Change connection") { changeMac = true; available = nil }
                    } header: {
                        Text(store.server).textCase(nil)
                    }
                }

                if let available {
                    Section {
                        if available.isEmpty {
                            Text("No cards yet. Ask your agent to save a question you want to revisit.")
                        } else {
                            ForEach(available) { notebook in
                                Button {
                                    if !selected.insert(notebook.name).inserted { selected.remove(notebook.name) }
                                } label: {
                                    HStack {
                                        Image(systemName: selected.contains(notebook.name) ? "checkmark.circle.fill" : "circle")
                                        Text(notebook.name).foregroundStyle(.primary)
                                        Spacer()
                                        Text("\(notebook.count)").foregroundStyle(.secondary)
                                    }
                                }
                            }
                            Button("Download selected", systemImage: "arrow.down.circle") {
                                run {
                                    let names = selected.sorted()
                                    try await store.download(names)
                                    if !walk.hasDraft, let next = store.cards.first(where: { !$0.sample && names.contains($0.notebook) }) {
                                        walk.begin(Shelf(next))
                                    }
                                    dismiss()
                                }
                            }.disabled(selected.isEmpty)
                        }
                    } header: {
                        Text("On your Mac")
                    } footer: {
                        Text("Downloaded notebooks work offline. Unselecting one leaves its local copy in place.")
                    }
                }
            }
            .disabled(busy)
            .navigationTitle("Sync with Mac")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() }.disabled(busy) }
            .onAppear { address = store.server }
        }.interactiveDismissDisabled(busy)
    }

    private func listNotebooks() async throws {
        available = try await store.notebooks()
        selected = Set(store.cards.filter { !$0.sample }.map(\.notebook))
            .intersection(available?.map(\.name) ?? [])
    }

    private func run(_ action: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }
        message = nil
        problem = nil
        busy = true
        Task { @MainActor in
            defer { busy = false }
            do { try await action() } catch { problem = error.localizedDescription }
        }
    }
}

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
                                Label(cards[clip.cardId]?.prompt ?? "Recording", systemImage: "waveform")
                            }.disabled(walk.hasDraft)
                        }
                    } header: {
                        Text("Recordings to transcribe")
                    } footer: {
                        if let problem { Text(problem) }
                        else if walk.hasDraft { Text("Finish your current answer before opening a recording.") }
                        else { Text("Choose a recording to play it or retry transcription.") }
                    }
                }
                ForEach(latest) { last in
                    Section {
                        ForEach(sessions[last.sessionId] ?? []) { attempt in
                            let card = cards[attempt.cardId]
                            VStack(alignment: .leading, spacing: 12) {
                                Text(card.map { Shelf($0).label } ?? "Notebook").foregroundStyle(Color.mintLeaf).font(.caption)
                                Text(card?.prompt ?? "Question").font(.system(.headline, design: .serif))
                                Text(attempt.transcript).textSelection(.enabled)
                            }.padding(.vertical, 8)
                        }
                    } header: {
                        if let date = try? Date(last.createdAt, strategy: .iso8601) {
                            Text(date.formatted(date: .abbreviated, time: .shortened))
                        }
                    }
                }
            }
            .overlay {
                if latest.isEmpty && store.recordings.isEmpty {
                    ContentUnavailableView("No answers yet", systemImage: "clock",
                        description: Text("Each saved attempt will appear here, even offline."))
                }
            }
            .navigationTitle("Answer history")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() } }
        }
    }
}
