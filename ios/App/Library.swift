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
    @State private var confirmedLibrary = false
    @State private var message: String?
    @State private var problem: String?

    private var pairing: Bool { store.server.isEmpty || changeMac || !invitation.isEmpty }

    var body: some View {
        NavigationStack {
            Form {
                Group {
                    if let problem { Text(problem).foregroundStyle(Color.peach) }
                    if let issue = store.uploadProblem, issue != problem { Text(issue).foregroundStyle(Color.peach) }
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
                                    let sent = try await store.sync(selected)
                                    let count = store.cards.filter { !$0.sample && selected.contains($0.notebook) }.count
                                    let noun = count == 1 ? "question" : "questions"
                                    message = (sent > 0 ? "Sent \(sent) · " : "") + "\(count) \(noun) offline"
                                    walk.refreshAfterSync()
                                    if available == nil { try await listNotebooks() }
                                }
                            }
                        } footer: {
                            Text("Only finished walks sync. Audio and demo answers stay here.")
                        }
                        Section {
                            if let available {
                                if available.isEmpty {
                                    Text("Ask your agent to leave a question for your walk.")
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
                            Text("Turning off a notebook keeps its downloaded questions.")
                        }
                        Button("Pair another Mac") { changeMac = true }
                    }
                }.listRowBackground(Color.dock)
            }
            .scrollContentBackground(.hidden)
            .background(Color.lagoonSheet)
            .disabled(busy)
            .navigationTitle("Sync with Mac")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Done") { dismiss() }.disabled(busy) }
            .onAppear {
                selected = store.subscriptions
                if !pairing { run { try await listNotebooks() } }
            }
        }.interactiveDismissDisabled(busy)
        .onChange(of: invitation) { confirmedLibrary = false }
    }

    private var pairingForm: some View {
        let parsed = try? MacInvitation(invitation)
        let needsConfirmation = parsed.map(store.needsLibraryConfirmation) ?? false
        return Section {
            Label("Use the same Tailscale network.", systemImage: "network")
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
            if needsConfirmation {
                Toggle("This is the same library", isOn: $confirmedLibrary)
                Text("Unsent answers for this address will go to this library.").font(.footnote)
            }
            Button("Connect to Mac") {
                guard let parsed else { return }
                run {
                    let prior = store.server
                    available = try await store.pair(parsed, confirmingLegacyLibrary: confirmedLibrary)
                    if store.server != prior { walk.restore() }
                    selected = store.subscriptions
                    invitation = ""
                    changeMac = false
                    message = "Choose notebooks to take offline."
                }
            }.disabled(parsed == nil || (needsConfirmation && !confirmedLibrary))
            if !store.server.isEmpty {
                Button("Cancel") { invitation = ""; changeMac = false; problem = nil }
            }
        } header: {
            Text("Pair a Mac")
        } footer: {
            Text("Check the address. Codes expire after five minutes.")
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
                                    Text(attempt.transcript).textSelection(.enabled)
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
        return card.readAt == nil ? "Synced to Mac" : "Read by agent"
    }
}
