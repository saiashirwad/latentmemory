import AVFAudio
import Foundation

extension Walk {
    var interrupted: Bool { interruptedURL != nil && interruptedURL == draft?.recordingURL }
    var level: Double { recorder.level }
    var elapsed: TimeInterval { recorder.elapsed }

    func configureRecorder() {
        recorder.onInterruption = { [weak self] in
            guard let self else { return }
            started = nil
            interruptedURL = draft?.recordingURL
        }
    }

    func start() async {
        guard controls.record else { return }
        await recordClip()
    }

    func resume() async {
        guard controls.retry, interrupted else { return }
        await recordClip()
    }

    private func recordClip() async {
        guard let original = draft else { return }
        stopPlayback()
        busy = "Starting microphone…"
        defer { busy = nil }
        do {
            try await recorder.requestAccess()
            let url = try store.newRecordingURL()
            var next = original
            let previous = original.clips
            let duration = previous.compactMap(Recording.duration).reduce(0, +)
            // After an interruption, transcribe both sides of the break. After
            // review, only transcribe the addition, preserving edits verbatim.
            if original.transcribed { next.pendingFrom = previous.count }
            next.previousRecordings = previous.isEmpty ? nil : previous
            next.recordedAt = original.recordedAt ?? Date.now.ISO8601Format()
            next.recordingURL = url
            next.transcribed = false
            guard persist(next) else { return }
            do {
                try recorder.start(url: url, priorDuration: duration)
            } catch {
                guard persist(original) else { return }
                throw error
            }
            interruptedURL = nil
            started = Date.now.addingTimeInterval(-duration)
        } catch {
            warning = error.localizedDescription
        }
    }

    func stop() async {
        guard controls.stop else { return }
        recorder.stop()
        started = nil
        await transcribe()
    }

    func transcribe() async {
        guard controls.retry, var next = draft else { return }
        let clips = next.clips
        let offset = next.pendingFrom ?? 0
        guard clips.indices.contains(offset) else {
            warning = "Couldn’t find the recording."
            return
        }
        stopPlayback()
        warning = nil
        interruptedURL = nil
        #if targetEnvironment(simulator)
        busy = "Transcribing on this Mac…"
        #else
        busy = "Preparing speech…"
        #endif
        let job = Task { [self] in
            try await Recording.withAudio(Array(clips[offset...])) { url in
                #if targetEnvironment(simulator)
                return try await store.simulatorTranscript(url)
                #else
                return try await recorder.transcribe(url: url) { [weak self] in
                    if !Task.isCancelled { self?.busy = "Transcribing…" }
                }
                #endif
            }
        }
        recognition = job
        defer { busy = nil; recognition = nil }
        do {
            let result = try await job.value
            guard !job.isCancelled else { throw CancellationError() }
            next.text += (next.text.isEmpty ? "" : "\n\n") + result
            next.transcribed = true
            next.pendingFrom = nil
            persist(next)
        } catch {
            warning = job.isCancelled ? "Recording kept." : error.localizedDescription
        }
    }

    var canCancel: Bool { recognition != nil }
    func cancelTranscription() { recognition?.cancel() }

    // An incomplete last take (for example after a force quit) must not
    // make earlier audio impossible to transcribe or edit.
    func discardLastClip() {
        guard controls.retry, var next = draft, var earlier = next.previousRecordings,
              let last = earlier.popLast() else { return }
        stopPlayback()
        next.recordingURL = last
        next.previousRecordings = earlier.isEmpty ? nil : earlier
        if next.pendingFrom == earlier.count + 1 {
            next.transcribed = true
            next.pendingFrom = nil
        }
        if persist(next) { interruptedURL = nil }
    }

    func discard(audioOnly: Bool) {
        guard !inProgress, var next = draft else { return }
        stopPlayback()
        if !audioOnly { next.text = "" }
        next.recordedAt = nil
        next.recordingURL = nil
        next.previousRecordings = nil
        next.pendingFrom = nil
        next.transcribed = false
        if persist(next) { interruptedURL = nil }
    }

    func togglePlayback() {
        guard let clips = draft?.clips, !clips.isEmpty, !inProgress else { return }
        if playing { stopPlayback(); return }
        playing = true
        playbackTask = Task {
            do {
                try Task.checkCancellation()
                let session = AVAudioSession.sharedInstance()
                try session.setCategory(.playback)
                try session.setActive(true)
                // Play originals in order, even if a later file is missing.
                for url in clips {
                    try Task.checkCancellation()
                    let audio = try AVAudioPlayer(contentsOf: url)
                    guard audio.play() else { throw WalkError("Couldn’t play the recording.") }
                    player = audio
                    while audio.isPlaying { try await Task.sleep(for: .milliseconds(75)) }
                }
            } catch is CancellationError {
                return
            } catch {
                warning = error.localizedDescription
            }
            if !Task.isCancelled { stopPlayback() }
        }
    }

    func stopPlayback() {
        guard playing else { return }
        playbackTask?.cancel()
        playbackTask = nil
        player?.stop()
        player = nil
        playing = false
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }
}
