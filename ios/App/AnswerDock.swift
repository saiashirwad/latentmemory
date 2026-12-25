import SwiftUI

/// Align the recording target with the button that started it. Sample audio
/// only while the control is visible. Silence leaves the elapsed clock running.
struct Ripple: View {
    let walk: Walk
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scene

    var body: some View {
        TimelineView(.animation(minimumInterval: reduceMotion ? 1 : 1/24, paused: scene != .active)) { _ in
            let volume = reduceMotion ? 0.3 : 0.12 + 0.60 * walk.level
            Button { Task { await walk.stop() } } label: {
                RoundedRectangle(cornerRadius: 4.5)
                    .fill(Color.ink)
                    .frame(width: 20, height: 20)
                    .frame(width: 64, height: 64)
                    .background(Color.mintLeaf, in: Circle())
                    .background {
                        ring(scale: 0.055 + 0.145 * volume, opacity: 0.19 + 0.31 * volume)
                        ring(scale: 0.12 + 0.29 * volume, opacity: 0.08 + 0.18 * volume)
                    }
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Stop recording")
            .accessibilityValue(clock)
            .overlay(alignment: .leading) {
                Text(clock)
                    .font(.custom("DMMono-Regular", fixedSize: 15))
                    .foregroundStyle(Color.mist)
                    .fixedSize()
                    .offset(x: 94)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
        }
    }

    private var clock: String { walk.mediaTime }

    private func ring(scale: CGFloat, opacity: Double) -> some View {
        Circle().stroke(Color.mintLeaf.opacity(opacity), lineWidth: 1.5)
            .scaleEffect(1 + 1.20 * scale)
    }
}

extension Walk {
    var mediaTime: String {
        let seconds = max(0, Int(elapsed))
        return String(format: "%02d:%02d", seconds / 60, seconds % 60)
    }
}

struct AnswerDock: View {
    let walk: Walk
    @Binding var typing: Bool
    var focused: FocusState<Bool>.Binding
    @State private var confirmDiscard = false
    @State private var guardUntil = Date.distantPast

    private var reviewing: Bool { typing || walk.hasDraft }
    private var audio: Bool { walk.draft?.recordingURL != nil }

    var body: some View {
        VStack(spacing: 10) {
            if let warning = walk.warning {
                Text(warning).foregroundStyle(Color.peach).font(.footnote)
                    .lineLimit(4).textSelection(.enabled)
            }
            if walk.interrupted && !walk.inProgress {
                Text("Recording stopped at \(walk.mediaTime)").font(.outfit(17))
            }
            if audio && !walk.inProgress {
                HStack {
                    Button(walk.playing ? "Stop playback" : "Play recording",
                           systemImage: walk.playing ? "stop.fill" : "play.fill") { walk.togglePlayback() }
                    Spacer()
                    if walk.controls.retry {
                        Button("Keep for later") { walk.keepForLater() }
                    } else if walk.controls.save {
                        Text("Saving keeps text only.").font(.footnote).foregroundStyle(Color.mist)
                    }
                }
                .font(.outfit(16)).frame(minHeight: 44)
            }
            ZStack {
                if walk.started != nil {
                    Ripple(walk: walk)
                } else if let busy = walk.busy {
                    HStack {
                        ProgressView()
                        Text(busy)
                        if walk.canCancel { Button("Cancel") { walk.cancelTranscription() } }
                    }
                    .font(.outfit(16))
                } else {
                    dock
                }
            }
            .frame(height: 74)
        }
        .padding(.horizontal, 23)
        .padding(.bottom, 10)
        .onChange(of: walk.busy) { old, new in
            if old != nil && new == nil && walk.started == nil { protectNextTap() }
        }
        .sensoryFeedback(.impact(weight: .medium), trigger: walk.started != nil)
        .confirmationDialog("Discard this answer?", isPresented: $confirmDiscard, titleVisibility: .visible) {
            if walk.controls.retry && (walk.draft?.clips.count ?? 0) > 1 {
                Button("Discard last clip only", role: .destructive) { walk.discardLastClip() }
            }
            if audio && walk.draft?.text.isEmpty == false {
                Button("Delete audio and keep text", role: .destructive) { walk.discard(audioOnly: true) }
            }
            Button("Discard", role: .destructive) {
                walk.discard(audioOnly: false)
                if !walk.hasDraft { typing = false; focused.wrappedValue = false }
            }
            Button("Keep editing", role: .cancel) {}
        }
    }

    private var dock: some View {
        HStack(spacing: 10) {
            if walk.interrupted {
                side("Discard answer", "trash", discard)
                Button("Review") { Task { await walk.transcribe() } }.frame(minHeight: 48)
                Button("Resume") { Task { await walk.resume() } }.buttonStyle(ActionStyle())
            } else if walk.controls.retry {
                side("Discard answer", "trash", discard)
                Button("Retry") { Task { await walk.transcribe() } }.buttonStyle(ActionStyle())
                    .accessibilityLabel("Retry transcription")
                keyboard
            } else if reviewing {
                side("Discard answer", "xmark", discard)
                if focused.wrappedValue { keyboard }
                else { side("Add a thought", "mic.badge.plus", record) }
                primary("Save answer", "checkmark") {
                    focused.wrappedValue = false
                    walk.advance(saving: true)
                    if !walk.hasDraft { typing = false }
                    protectNextTap()
                }
                .accessibilityHint(audio ? "Deletes the recording and keeps your text." : "")
                .disabled(!walk.controls.save)
            } else {
                keyboard
                primary("Record answer", "mic", record)
                side("Skip", "arrow.right") { walk.advance(saving: false) }
            }
        }
        .padding(7)
        .background(Color.dock, in: Capsule())
        .buttonStyle(.plain)
    }

    private var keyboard: some View {
        side(focused.wrappedValue ? "Done typing" : "Type answer",
             focused.wrappedValue ? "keyboard.chevron.compact.down" : "keyboard") {
            typing = true
            focused.wrappedValue.toggle()
        }
    }

    private func discard() {
        if walk.hasDraft { confirmDiscard = true }
        else { focused.wrappedValue = false; typing = false }
    }

    private func record() {
        focused.wrappedValue = false
        Task { await walk.start() }
    }

    // A second tap after Stop or Save must not commit a just-transcribed draft
    // or skip the first question on the next screen.
    private func protectNextTap() { guardUntil = .now.addingTimeInterval(0.38) }

    private func side(_ label: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button { if Date.now >= guardUntil { action() } } label: {
            Image(systemName: icon).font(.system(size: 21, weight: .medium))
                .frame(width: 62, height: 60).contentShape(Rectangle())
        }.accessibilityLabel(label)
    }

    private func primary(_ label: String, _ icon: String, _ action: @escaping () -> Void) -> some View {
        Button { if Date.now >= guardUntil { action() } } label: {
            Image(systemName: icon)
                .font(.system(size: 24, weight: .medium))
                .foregroundStyle(Color.ink)
                .frame(maxWidth: .infinity, minHeight: 60)
                .background(Color.mintLeaf, in: Capsule())
        }.accessibilityLabel(label)
    }
}
