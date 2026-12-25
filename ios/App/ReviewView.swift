import SwiftUI

private enum Panel: String, Identifiable {
    case sync, history
    var id: String { rawValue }
}

struct ReviewView: View {
    let walk: Walk
    @ObservedObject var store: WalkStore
    @State private var sheet: Panel?
    @State private var invitation = ""
    @State private var preparing = false
    @State private var readiness: String?
    @State private var typing = false
    @State private var confirmDiscard = false
    @FocusState private var focused: Bool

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
            } else {
                header
                if let card = walk.card {
                    question(card)
                    controls.padding(.horizontal, 24)
                } else {
                    completion
                }
            }
        }
        .padding(.bottom, 14)
        .background(Color.ink.ignoresSafeArea())
        .foregroundStyle(Color.paper)
        .alert("Offline speech", isPresented: Binding(
            get: { readiness != nil }, set: { if !$0 { readiness = nil } }
        )) { Button("OK") { readiness = nil } } message: { Text(readiness ?? "") }
        .task(id: preparing) {
            guard preparing else { return }
            defer { preparing = false }
            do {
                try await HexSpeech.prepareOffline()
                readiness = "The Apple speech model is installed on this iPhone."
            } catch {
                if !Task.isCancelled { readiness = error.localizedDescription }
            }
        }
        .onOpenURL { link in
            guard !walk.inProgress, (try? MacInvitation(link.absoluteString)) != nil else { return }
            walk.stopPlayback()
            invitation = link.absoluteString
            sheet = .sync
        }
        .sheet(item: $sheet, onDismiss: { invitation = "" }) { panel in
            switch panel {
            case .sync: SyncView(store: store, walk: walk, invitation: $invitation)
            case .history: HistoryView(store: store, walk: walk)
            }
        }
        .onChange(of: walk.card?.id) { typing = false; focused = false }
        .confirmationDialog("Remove this draft?", isPresented: $confirmDiscard, titleVisibility: .visible) {
            if walk.draft?.recordingURL != nil && walk.draft?.text.isEmpty == false {
                Button("Delete audio and keep text", role: .destructive) {
                    walk.discard(audioOnly: true)
                }
            }
            Button("Discard entire draft", role: .destructive) {
                walk.discard(audioOnly: false)
                typing = false
                focused = false
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    private var header: some View {
        let shelves = Set(store.cards.map(Shelf.init)).sorted { a, b in
            a.sample == b.sample ? a.name < b.name : !a.sample
        }
        return HStack(spacing: 8) {
            Menu {
                Section("On this iPhone") {
                    ForEach(shelves) { shelf in
                        Button {
                            walk.begin(shelf)
                        } label: {
                            Label(shelf.label, systemImage: walk.shelf == shelf ? "checkmark" : "book")
                        }
                    }
                    .disabled(walk.hasDraft)
                }
                #if !targetEnvironment(simulator)
                Button(preparing ? "Cancel speech setup" : "Prepare offline speech", systemImage: "waveform") {
                    preparing.toggle()
                }
                #endif
                if walk.hasDraft {
                    Button("Discard draft", role: .destructive) { confirmDiscard = true }
                } else if walk.card != nil {
                    Button("End walk", systemImage: "flag") { walk.finish() }
                }
            } label: {
                HStack(spacing: 9) {
                    if preparing { ProgressView() }
                    else { Image(systemName: "book.closed").foregroundStyle(Color.mintLeaf) }
                    Text(walk.shelf.label).font(.headline).lineLimit(1)
                    Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(Color.mist)
                }.frame(minHeight: 44)
            }
            .accessibilityIdentifier("shelves")
            Spacer()
            Button { walk.stopPlayback(); sheet = .history } label: {
                Image(systemName: "clock.arrow.circlepath").frame(width: 44, height: 44)
                    .overlay(alignment: .topTrailing) {
                        if !store.recordings.isEmpty {
                            Circle().fill(Color.peach).frame(width: 10, height: 10)
                        }
                    }
            }.accessibilityLabel("Answer history")
            Button { walk.stopPlayback(); sheet = .sync } label: {
                Image(systemName: "arrow.triangle.2.circlepath")
                    .frame(width: 44, height: 44)
                    .background(.white.opacity(0.08), in: Circle())
                    .overlay(alignment: .topTrailing) {
                        if store.pendingCount > 0 {
                            Circle().fill(Color.peach).frame(width: 10, height: 10)
                        }
                    }
            }.accessibilityLabel("Sync with Mac")
        }
        .disabled(walk.inProgress)
        .font(.title3)
        .padding(.leading, 24).padding(.trailing, 20).padding(.vertical, 10)
    }

    private func question(_ card: Card) -> some View {
        let editing = typing || walk.draft?.text.isEmpty == false
        let number = walk.total - walk.queue.count + 1
        return ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                HStack(spacing: 12) {
                    Text("QUESTION \(number) OF \(walk.total)").tracking(1.5)
                        .font(.caption.weight(.semibold))
                    Spacer()
                    HStack(spacing: 4) {
                        ForEach(1..<(walk.total + 1), id: \.self) { i in
                            Capsule().fill(Color.mintLeaf.opacity(i <= number ? 1 : 0.18))
                                .frame(width: 11, height: 3)
                        }
                    }.accessibilityHidden(true)
                }
                .foregroundStyle(Color.mintLeaf)
                Text(card.prompt)
                    .font(.system(editing ? .title2 : .largeTitle, design: .serif, weight: .medium))
                    .lineSpacing(4).fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader).accessibilityIdentifier("prompt")
                if editing {
                    TextField("Your answer", text: Binding(get: { walk.draft?.text ?? "" },
                              set: { walk.edit($0) }), axis: .vertical)
                        .lineLimit(4...14).focused($focused)
                        .font(.body).tint(.mintLeaf).lineSpacing(4)
                        .padding(16).background(.white.opacity(0.065), in: RoundedRectangle(cornerRadius: 18))
                        .disabled(!walk.controls.edit)
                        .accessibilityIdentifier("answer")
                }
            }
            .padding(.horizontal, 26)
            .padding(.top, editing ? 8 : 44)
            .padding(.bottom, 18)
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if !editing && !walk.inProgress && walk.warning == nil && walk.draft?.recordingURL == nil {
                NightWalk().frame(height: 156).allowsHitTesting(false)
            }
        }
    }

    @ViewBuilder private var controls: some View {
        let actions = walk.controls
        let hasAudio = walk.draft?.recordingURL != nil
        VStack(spacing: 10) {
            if let warning = walk.warning {
                Text(warning).font(.footnote).foregroundStyle(Color.peach)
                    .fixedSize(horizontal: false, vertical: true).padding(.bottom, 4)
            }
            if let started = walk.started {
                Text(started, style: .timer).font(.system(.largeTitle, design: .monospaced))
                    .foregroundStyle(Color.peach).padding(.vertical)
                Button("Stop recording", systemImage: "stop.fill") { Task { await walk.stop() } }
                    .buttonStyle(ActionStyle(fill: .peach))
                #if targetEnvironment(simulator)
                Text("Simulator uses speech on this Mac").font(.subheadline).foregroundStyle(Color.mist).frame(height: 44)
                #else
                Text("Recording on this iPhone").font(.subheadline).foregroundStyle(Color.mist).frame(height: 44)
                #endif
            } else if let busy = walk.busy {
                HStack { ProgressView(); Text(busy) }.frame(height: 60)
                if walk.canCancel {
                    Button("Cancel transcription") { walk.cancelTranscription() }.frame(minHeight: 44)
                }
            } else {
                if hasAudio {
                    HStack {
                        Button(walk.playing ? "Stop playback" : "Play recording", systemImage: walk.playing ? "stop" : "play") {
                            walk.togglePlayback()
                        }
                        Spacer()
                        Button("Remove", systemImage: "trash") { confirmDiscard = true }
                    }.font(.subheadline).frame(minHeight: 44)
                }
                if actions.retry {
                    Button("Retry transcription", systemImage: "waveform") { Task { await walk.transcribe() } }
                        .buttonStyle(ActionStyle())
                } else if actions.save {
                    Button("Save answer", systemImage: "checkmark") {
                        focused = false
                        walk.advance(saving: true)
                    }.buttonStyle(ActionStyle()).sensoryFeedback(.success, trigger: walk.saved)
                } else if !hasAudio {
                    Button("Record answer", systemImage: "mic.fill") {
                        focused = false
                        Task { await walk.start() }
                    }.buttonStyle(ActionStyle())
                }
                HStack(spacing: 28) {
                    if focused {
                        Button("Done", systemImage: "keyboard.chevron.compact.down") { focused = false }
                    } else if !actions.save || actions.retry {
                        Button("Type answer", systemImage: "keyboard") {
                            typing = true
                            focused = true
                        }
                    } else if !hasAudio {
                        Button("Add voice", systemImage: "mic") { Task { await walk.start() } }
                    }
                    if actions.retry {
                        Button("Keep for later", systemImage: "clock") { walk.keepForLater() }
                    } else if actions.skip && !hasAudio {
                        Button("Skip", systemImage: "forward.end") { walk.advance(saving: false) }
                    } else if hasAudio && actions.save && !focused {
                        Text("Saving keeps only the text.").font(.footnote)
                    }
                }.font(.subheadline.weight(.medium)).foregroundStyle(Color.mist).frame(minHeight: 44)
            }
        }
    }

    private var completion: some View {
        VStack(spacing: 20) {
            Spacer()
            Image(systemName: "moon.stars").font(.largeTitle).foregroundStyle(Color.mintLeaf)
            Text("Walk complete").font(.system(.largeTitle, design: .serif))
            Text(walk.saved == 1 ? "1 answer saved on this iPhone." : "\(walk.saved) answers saved on this iPhone.")
            if !store.recordings.isEmpty {
                Button("Review recordings (\(store.recordings.count))", systemImage: "waveform") {
                    sheet = .history
                }
            }
            if walk.shelf.sample {
                Text("Demo answers stay on this iPhone.").font(.footnote).foregroundStyle(Color.mist)
            }
            Spacer()
            NightWalk().frame(height: 132).padding(.horizontal, -24)
            Button(store.pendingCount > 0 ? "Sync with Mac" : "Choose notebooks", systemImage: "arrow.triangle.2.circlepath") {
                sheet = .sync
            }.buttonStyle(ActionStyle())
            Button("Start another walk") { walk.begin(walk.shelf) }.frame(minHeight: 44)
        }.padding(.horizontal, 24)
    }
}
