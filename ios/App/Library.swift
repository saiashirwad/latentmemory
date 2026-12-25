import SwiftUI

struct SyncView: View {
    @ObservedObject var store: WalkStore
    let walk: Walk
    @Binding var invitation: String
    @Environment(\.dismiss) private var dismiss
    @State private var available: [Notebook]?
    @State private var selected = Set<String>()
    @State private var busy = false
    @State private var changeMac = false
    @State private var message: String?
    @State private var problem: String?

    private var pairing: Bool { store.server.isEmpty || changeMac || !invitation.isEmpty }

    var body: some View {
        NavigationStack {
            Form {
                if let problem { Text(problem).foregroundStyle(Color.peach) }
                if let message { Text(message).foregroundStyle(Color.mintLeaf) }
                if busy { ProgressView() }
                if pairing {
                    pairingForm
                } else {
                    Section {
                        Label("Paired over " + (store.server.hasPrefix("http://127.") ? "loopback" : "Tailscale"),
                              systemImage: "laptopcomputer")
                        Text(store.server).font(.footnote.monospaced()).foregroundStyle(.secondary)
                        if let date = store.lastSync {
                            Text("Last sync \(date.formatted(.relative(presentation: .named)))").font(.footnote)
                        }
                        if store.pendingCount > 0 {
                            Text("\(store.pendingCount) waiting to send").foregroundStyle(Color.peach)
                        }
                        Button("Sync now", systemImage: "arrow.triangle.2.circlepath") {
                            run {
                                let wasEmpty = store.cards.allSatisfy(\.sample)
                                let sent = try await store.sync(selected)
                                let count = store.cards.filter { !$0.sample && selected.contains($0.notebook) }.count
                                message = "Sent \(sent) · \(count) cards available offline"
                                if wasEmpty, !walk.hasDraft, let card = store.cards.first(where: { !$0.sample }) {
                                    walk.begin(Shelf(card))
                                }
                                if available == nil { try await listNotebooks() }
                            }
                        }
                    } footer: {
                        Text("Send saved answers and refresh selected notebooks. Audio, drafts and demo answers stay on this iPhone.")
                    }
                    Section {
                        if let available {
                            if available.isEmpty {
                                Text("No cards yet. Ask your agent to save a question, then refresh here.")
                            }
                            ForEach(available) { notebook in
                                Toggle(isOn: Binding(get: { selected.contains(notebook.name) }, set: { enabled in
                                    if enabled { selected.insert(notebook.name) } else { selected.remove(notebook.name) }
                                })) {
                                    HStack { Text(notebook.name); Text("\(notebook.count)").foregroundStyle(.secondary) }
                                }
                            }
                        }
                        Button("Refresh list", systemImage: "arrow.clockwise") { run { try await listNotebooks() } }
                    } header: {
                        Text("Notebooks")
                    } footer: {
                        Text("Tap Sync now to save your selection. Turning a notebook off keeps its downloaded cards.")
                    }
                    Button("Pair another Mac") { changeMac = true }
                }
            }
            .disabled(busy)
            .navigationTitle("Sync with Mac")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() }.disabled(busy) }
            .onAppear {
                selected = store.subscriptions
                if !pairing { run { try await listNotebooks() } }
            }
        }.interactiveDismissDisabled(busy)
    }

    private var pairingForm: some View {
        let parsed = try? MacInvitation(invitation)
        return Section {
            Label("Connect both devices to Tailscale.", systemImage: "network")
            if parsed == nil {
                Text("Ask your agent to pair this iPhone or run \u{201C}lm pair\u{201D} on your Mac.")
                InvitationPicker(invitation: $invitation, problem: $problem)
                SecureField("Paste invitation", text: $invitation)
                    .textInputAutocapitalization(.never).autocorrectionDisabled()
            }
            if let parsed {
                Label(parsed.server, systemImage: "laptopcomputer").font(.subheadline.monospaced())
                Button("Use a different code") { invitation = ""; problem = nil }
            } else if !invitation.isEmpty {
                Text("Paste a complete invitation from your Mac.").foregroundStyle(Color.peach)
            }
            Button("Connect to Mac") {
                guard let parsed else { return }
                run {
                    let prior = store.server
                    available = try await store.pair(parsed)
                    if store.server != prior { walk.restore() }
                    selected = store.subscriptions
                    invitation = ""
                    changeMac = false
                    message = "Connected. Choose what to take offline."
                }
            }.disabled(parsed == nil)
            if !store.server.isEmpty {
                Button("Cancel") { invitation = ""; changeMac = false; problem = nil }
            }
        } header: {
            Text("Pair a Mac")
        } footer: {
            Text("Check the address before connecting. Each invitation works once for five minutes. Your Rust demo stays on this phone.")
        }
    }

    private func listNotebooks() async throws {
        available = try await store.notebooks()
        selected.formIntersection(available?.map(\.name) ?? [])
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
