import SwiftUI

enum Panel: String, Identifiable {
    case questions, context, sync, history
    var id: String { rawValue }
}

struct ReviewView: View {
    let walk: Walk
    @ObservedObject var store: WalkStore
    @Environment(\.scenePhase) private var phase
    @State private var sheet: Panel?
    @AppStorage("introducedSpace") private var introducedSpace = false
    @State private var preparing = false
    @State private var readiness: String?
    @State private var typing = false
    @FocusState private var focused: Bool

    private var reviewing: Bool {
        !walk.inProgress && (typing || walk.draft?.text.isEmpty == false || walk.draft?.transcribed == true)
    }

    var body: some View {
        VStack(spacing: 0) {
            if let error = store.loadError {
                ContentUnavailableView {
                    Label("Can’t open your walks", systemImage: "externaldrive.badge.exclamationmark")
                } description: {
                    Text(error)
                } actions: {
                    Button("Try again") { store.reload(); walk.restore() }
                }
            } else if let card = walk.card {
                if !reviewing {
                    header
                        .opacity(walk.inProgress ? 0 : 1)
                        .accessibilityHidden(walk.inProgress)
                        .disabled(walk.inProgress)
                        .frame(height: 84)
                }
                question(card)
                AnswerDock(walk: walk, typing: $typing, focused: $focused)
            } else {
                header
                WalkSummary(walk: walk, store: store, sheet: $sheet)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.ink.ignoresSafeArea())
        .foregroundStyle(Color.paper)
        .statusBarHidden(walk.started != nil)
        .onAppear {
            #if DEBUG && targetEnvironment(simulator)
            if ProcessInfo.processInfo.environment["WALK_TEST"] != nil ||
               ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil { return }
            #endif
            guard !introducedSpace, store.server.isEmpty, !walk.hasDraft,
                  walk.held.isEmpty, store.loadError == nil else { return }
            introducedSpace = true
            sheet = .sync
        }
        .task(id: phase == .active && store.pendingCount > 0 && store.uploadProblem == nil) {
            // Only released text reaches the network. Retry on foreground and
            // while the phone is awake, without requiring another completed walk.
            var delay = 3
            while phase == .active && store.pendingCount > 0 && store.uploadProblem == nil && !Task.isCancelled {
                do { try await store.upload() } catch is CancellationError { return } catch {}
                if store.pendingCount == 0 { return }
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                delay = min(delay * 2, 60)
            }
        }
        .alert("Offline speech", isPresented: Binding(
            get: { readiness != nil }, set: { if !$0 { readiness = nil } }
        )) { Button("OK") { readiness = nil } } message: { Text(readiness ?? "") }
        .task(id: preparing) {
            guard preparing else { return }
            defer { preparing = false }
            do {
                try await HexSpeech.prepareOffline()
                readiness = "Ready for offline recording."
            } catch {
                if !Task.isCancelled { readiness = error.localizedDescription }
            }
        }
        .task(id: phase == .active) {
            guard phase == .active, !store.server.isEmpty, !walk.inProgress, !store.syncing,
                  sheet == nil, store.lastSync?.timeIntervalSinceNow ?? -60 < -30 else { return }
            // The pull may succeed even if an outgoing walk needs attention.
            // Leave the cached queue usable and surface errors on manual sync.
            try? await store.sync()
            if !Task.isCancelled && phase == .active { walk.refreshAfterSync() }
        }
        .sheet(item: $sheet) { panel in
            Group {
                switch panel {
                case .questions: QuestionList(walk: walk, store: store, sheet: $sheet, preparing: $preparing)
                case .context:
                    if let card = walk.card { ContextSheet(card: card) }
                case .sync: SpaceView(store: store, walk: walk)
                case .history: HistoryView(store: store, walk: walk)
                }
            }
            .foregroundStyle(Color.paper)
            .presentationBackground(Color.lagoonSheet)
            .presentationDragIndicator(.visible)
            .tint(.mintLeaf)
        }
        .onChange(of: walk.card?.id) { typing = false; focused = false }
    }

    private var header: some View {
        HStack(spacing: 10) {
            Button { walk.stopPlayback(); sheet = .questions } label: {
                HStack(spacing: 9) {
                    if preparing { ProgressView() } else { VoiceMark() }
                    Text(walk.shelf.sample && store.server.isEmpty ? walk.shelf.name : walk.source(walk.shelf)).lineLimit(1).truncationMode(.middle)
                    Image(systemName: "chevron.down").font(.system(size: 12, weight: .medium))
                }.frame(minHeight: 48)
            }
            .accessibilityLabel("Questions for your walk")
            .accessibilityIdentifier("shelves")
            Spacer()
            if walk.card != nil && !walk.held.isEmpty && !walk.hasDraft {
                Button("Review walk") { walk.review() }.frame(minHeight: 48)
            } else if store.pendingCount > 0 {
                Button { sheet = .sync } label: {
                    Image(systemName: "icloud.and.arrow.up").frame(width: 44, height: 44)
                }.accessibilityLabel("Waiting to sync")
            } else if walk.canShuffle {
                Button { walk.shuffle() } label: {
                    Image(systemName: "shuffle").font(.system(size: 20, weight: .medium))
                        .frame(width: 44, height: 44).contentShape(Rectangle())
                }.accessibilityLabel("Shuffle").padding(.trailing, -8)
            }
        }
        .font(.outfit(17, 500))
        .padding(.horizontal, 24)
        .padding(.bottom, 12)
    }

    private func question(_ card: Card) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                if reviewing, card.threadId != nil {
                    Text(walk.source(Shelf(card))).foregroundStyle(Color.mist)
                }
                Prompt(text: card.prompt, compact: reviewing)
                if reviewing {
                    TextField("Your answer", text: Binding(
                        get: { walk.draft?.text ?? "" }, set: { walk.edit($0) }
                    ), axis: .vertical)
                    .frame(minHeight: 110, alignment: .topLeading)
                    .focused($focused)
                    .font(.outfit(20, 415))
                    .lineSpacing(4)
                    .accessibilityIdentifier("answer")
                    if let reference = card.answer, let text = walk.draft?.text,
                       !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        StudyDisclosure(kind: .reference, source: reference, onOpen: { focused = false })
                    }
                } else {
                    if card.brief?.isEmpty == false || card.quote != nil || card.reason != nil {
                        // Leave the space occupied so recording cannot move the
                        // last line when the reader has scrolled all the way down.
                        VStack(alignment: .leading, spacing: 10) {
                            if let brief = card.brief, !brief.isEmpty { Text(brief).foregroundStyle(Color.mist) }
                            if card.quote != nil || card.reason != nil {
                                Button { sheet = .context } label: {
                                    HStack {
                                        Text("Where we left off")
                                        Image(systemName: "chevron.right").font(.caption)
                                    }.frame(minHeight: 44)
                                }
                            }
                        }
                        .opacity(walk.inProgress ? 0 : 1)
                        .accessibilityHidden(walk.inProgress)
                        .disabled(walk.inProgress)
                    }
                    if let hint = card.hint {
                        StudyDisclosure(kind: .hint, source: hint, recording: walk.inProgress)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 24)
            .padding(.vertical, 16)
        }
        .id(card.id)
        .scrollDismissesKeyboard(.interactively)
        .scrollBounceBehavior(.basedOnSize)
    }
}
