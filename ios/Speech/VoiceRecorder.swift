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
    private var starting = false
    private var interruption: NSObjectProtocol?
    var onInterruption: (() -> Void)?

    isolated deinit {
        if recorder != nil { closeCapture() }
    }

    /// The caller persists a fresh URL before capture. Never overwrite an earlier answer.
    func start(url: URL) async throws {
        guard !starting, recorder == nil else { throw Failure.busy }
        starting = true
        defer { starting = false }
        guard await AVAudioApplication.requestRecordPermission() else { throw Failure.microphoneDenied }
        try Task.checkCancellation()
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
            capture.delegate = self
            observeInterruption(of: ObjectIdentifier(capture))
            guard capture.prepareToRecord(), capture.record() else { throw Failure.microphoneUnavailable }
        } catch {
            closeCapture()
            throw error
        }
    }

    func stop() throws {
        guard recorder != nil else { return }
        closeCapture()
    }

    func transcribe(url: URL, onReady: @escaping @MainActor @Sendable () -> Void) async throws -> String {
        guard recorder?.url != url else { throw Failure.busy }
        return try await HexSpeech.transcribe(url: url, onReady: onReady)
    }

    private func closeCapture() {
        if let interruption { NotificationCenter.default.removeObserver(interruption) }
        interruption = nil
        if let capture = recorder {
            recorder = nil
            capture.delegate = nil
            capture.stop()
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
        interruption = NotificationCenter.default.addObserver(
            forName: name, object: session, queue: .main
        ) { [weak self] note in
            if #unavailable(iOS 27) {
                guard let raw = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
                      AVAudioSession.InterruptionType(rawValue: raw) == .began else { return }
            }
            self?.interrupted(id)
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
