#if os(iOS)
// PCM capture and delayed audio-queue teardown adapted from Hex's
// ios/HEXMobile/AudioBackend.swift at dc93eb5d5ed7316f13b5bd486a74bc6b70589949.
// Copyright (c) 2026 Christopher Langton. MIT, see Hex-LICENSE.txt.
import AVFAudio
import Foundation

@MainActor
final class VoiceRecorder: NSObject, AVAudioRecorderDelegate {
    enum Failure: LocalizedError {
        case busy, microphoneDenied, microphoneUnavailable
        var errorDescription: String? {
            switch self {
            case .busy: "A recording is already in progress."
            case .microphoneDenied: "Allow microphone access in Settings to record an answer."
            case .microphoneUnavailable: "The microphone couldn’t start. Check your audio input and try again."
            }
        }
    }

    private let session = AVAudioSession.sharedInstance()
    private var recorder: AVAudioRecorder?
    private var observations: [NSObjectProtocol] = []
    private var priorDuration: TimeInterval = 0
    var onInterruption: (() -> Void)?

    /// Time in recorded media, excluding permission prompts, interruptions and review.
    var elapsed: TimeInterval { priorDuration + (recorder?.currentTime ?? 0) }

    /// Sample at the display's pace. The log scale keeps normal speech visible
    /// without letting a noise floor of -55 dB or less animate the ripple.
    var level: Double {
        guard let recorder, recorder.isRecording else { return 0 }
        recorder.updateMeters()
        let power = Double(recorder.averagePower(forChannel: 0))
        return min(1, max(0, (power + 55) / 45))
    }

    isolated deinit {
        if recorder != nil { closeCapture() }
    }

    /// Avoid leaving a phantom draft if the app quits at the permission prompt.
    func requestAccess() async throws {
        guard await AVAudioApplication.requestRecordPermission() else { throw Failure.microphoneDenied }
        try Task.checkCancellation()
    }

    /// The caller persists a fresh URL before capture. Never overwrite an earlier answer.
    func start(url: URL, priorDuration: TimeInterval) throws {
        guard recorder == nil else { throw Failure.busy }
        guard !FileManager.default.fileExists(atPath: url.path) else { throw CocoaError(.fileWriteFileExists) }
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try session.setCategory(.playAndRecord, mode: .default, options: [.allowBluetoothHFP])
        try session.setActive(true)

        do {
            let capture = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: kAudioFormatLinearPCM,
                AVSampleRateKey: 16_000,
                AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16,
                AVLinearPCMIsBigEndianKey: false,
                AVLinearPCMIsFloatKey: false
            ])
            recorder = capture
            capture.isMeteringEnabled = true
            capture.delegate = self
            observeInterruption(of: ObjectIdentifier(capture))
            guard capture.prepareToRecord(), capture.record() else { throw Failure.microphoneUnavailable }
            self.priorDuration = priorDuration
        } catch {
            closeCapture(failedStart: true)
            throw error
        }
    }

    func stop() {
        guard recorder != nil else { return }
        closeCapture()
    }

    func transcribe(url: URL, onReady: @escaping @MainActor @Sendable () -> Void) async throws -> String {
        guard recorder?.url != url else { throw Failure.busy }
        return try await HexSpeech.transcribe(url: url, onReady: onReady)
    }

    private func closeCapture(failedStart: Bool = false) {
        for token in observations { NotificationCenter.default.removeObserver(token) }
        observations.removeAll()
        if let capture = recorder {
            recorder = nil
            capture.delegate = nil
            let time = capture.currentTime
            capture.stop()
            if !failedStart {
                // iOS may have reset currentTime before notifying us.
                priorDuration += Recording.duration(capture.url) ?? time
            }
            // AudioQueue can still deliver callbacks after stop, including failed starts.
            Task {
                try? await Task.sleep(for: .seconds(5))
                withExtendedLifetime(capture) {}
            }
        }
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
    }

    private func observeInterruption(of id: ObjectIdentifier) {
        let name: Notification.Name
        if #available(iOS 27, *) {
            name = AVAudioSession.didBecomeInactiveNotification
        } else {
            name = AVAudioSession.interruptionNotification
        }
        observations = [name, AVAudioSession.mediaServicesWereLostNotification,
                        AVAudioSession.routeChangeNotification].map { notification in
            NotificationCenter.default.addObserver(
                forName: notification, object: session, queue: nil
            ) { [weak self] note in
                if #unavailable(iOS 27), note.name == AVAudioSession.interruptionNotification {
                    guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                          AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
                }
                if note.name == AVAudioSession.routeChangeNotification {
                    // Unplugging the active microphone should not silently
                    // continue with a different input inside a pocket.
                    guard let reason = note.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
                          AVAudioSession.RouteChangeReason(rawValue: reason) == .oldDeviceUnavailable,
                          let old = note.userInfo?[AVAudioSessionRouteChangePreviousRouteKey] as? AVAudioSessionRouteDescription,
                          let oldInput = old.inputs.first,
                          AVAudioSession.sharedInstance().currentRoute.inputs.first?.uid != oldInput.uid else { return }
                }
                self?.interrupted(id)
            }
        }
    }

    // A stale callback for an old take must never stop the next recording.
    private nonisolated func interrupted(_ id: ObjectIdentifier) {
        Task { @MainActor [weak self] in
            guard let self, let capture = self.recorder, ObjectIdentifier(capture) == id else { return }
            self.closeCapture()
            self.onInterruption?()
        }
    }

    nonisolated func audioRecorderDidFinishRecording(_ recorder: AVAudioRecorder, successfully flag: Bool) {
        interrupted(ObjectIdentifier(recorder))
    }

    nonisolated func audioRecorderEncodeErrorDidOccur(_ recorder: AVAudioRecorder, error: Error?) {
        interrupted(ObjectIdentifier(recorder))
    }
}
#endif
