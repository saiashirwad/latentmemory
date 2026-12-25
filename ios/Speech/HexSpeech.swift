// AppleSpeechModule, SpeechSegments and file recognition adapted from Hex
// https://github.com/anomalyco/hex/tree/dc93eb5d5ed7316f13b5bd486a74bc6b70589949/ios
// HEXShared/AppleSpeechModule.swift and HEXMobile/AppleSpeechTranscriber.swift.
// Copyright (c) 2026 Christopher Langton. MIT, see Hex-LICENSE.txt.
import AVFAudio
import Foundation
import Speech

/// One local analyzer per recording. Only the caller owns the source file.
nonisolated enum HexSpeech {
    enum Failure: LocalizedError {
        case unavailable, needsModel, empty, stalled
        var errorDescription: String? {
            switch self {
            case .unavailable: "On-device speech is unavailable for this language on this device."
            case .needsModel: "The speech model isn’t ready. Connect to the internet and retry the download."
            case .empty: "No speech was detected."
            case .stalled: "On-device speech stopped responding. Try again."
            }
        }
    }

    /// Ask for assets before leaving Wi-Fi. This does not open the microphone.
    static func prepareOffline() async throws {
        _ = try await prepareModule()
    }

    static func transcribe(url: URL, onReady: @escaping @MainActor @Sendable () -> Void = {}) async throws -> String {
        let file = try AVAudioFile(forReading: url)
        guard file.length > 0 else { throw Failure.empty }
        let duration = Double(file.length) / file.processingFormat.sampleRate
        // A stalled system speech service must not trap the user on one answer.
        let (stream, result) = AsyncThrowingStream<String, Error>.makeStream()
        let work = Task {
            do {
                let speech = try await prepareModule()
                try Task.checkCancellation()
                // Asset setup may download hundreds of MB. Only start timing
                // recognition once the on-device language model is installed.
                await onReady()
                let timeout = Task {
                    try await Task.sleep(for: .seconds(max(90, duration)))
                    result.finish(throwing: Failure.stalled)
                }
                defer { timeout.cancel() }
                let analyzer = SpeechAnalyzer(
                    modules: [speech.module],
                    options: SpeechAnalyzer.Options(priority: .userInitiated, modelRetention: .lingering)
                )
                try await analyzer.start(inputAudioFile: file, finishAfterFile: true)
                let text = try await speech.finalText()
                guard !text.isEmpty else { throw Failure.empty }
                result.yield(text)
                result.finish()
            } catch {
                result.finish(throwing: error)
            }
        }
        defer { work.cancel() }
        for try await text in stream { return text }
        throw CancellationError()
    }

    // Follow the phone's language preferences. Prefer an already installed
    // model for that language so a walk can start without a network.
    private static func prepareModule() async throws -> AppleSpeechModule {
        for identifier in Locale.preferredLanguages + [Locale.current.identifier, "en-US"] {
            let locale = Locale(identifier: identifier)
            var candidates: [(Locale, AppleSpeechModule)] = []
            if SpeechTranscriber.isAvailable,
               let match = await SpeechTranscriber.supportedLocale(equivalentTo: locale) {
                candidates.append((match, .speech(SpeechTranscriber(locale: match, preset: .transcription))))
            }
            if let match = await DictationTranscriber.supportedLocale(equivalentTo: locale) {
                candidates.append((match, .dictation(DictationTranscriber(locale: match, preset: .longDictation))))
            }
            guard !candidates.isEmpty else { continue }
            for (_, speech) in candidates {
                if await AssetInventory.status(forModules: [speech.module]) == .installed { return speech }
            }
            for (match, speech) in candidates {
                try Task.checkCancellation()
                _ = try? await AssetInventory.reserve(locale: match)
                do {
                    if let request = try await AssetInventory.assetInstallationRequest(supporting: [speech.module]) {
                        let progress = request.progress
                        try await withTaskCancellationHandler {
                            try await request.downloadAndInstall()
                        } onCancel: {
                            progress.cancel()
                        }
                    }
                    if await AssetInventory.status(forModules: [speech.module]) == .installed { return speech }
                } catch {
                    try Task.checkCancellation()
                }
            }
            throw Failure.needsModel
        }
        throw Failure.unavailable
    }
}

private nonisolated enum AppleSpeechModule {
    case speech(SpeechTranscriber)
    case dictation(DictationTranscriber)

    var module: any SpeechModule {
        switch self {
        case .speech(let transcriber): transcriber
        case .dictation(let transcriber): transcriber
        }
    }

    /// The final results joined (`SpeechSegments.joined`), once the analyzer has finished the file.
    func finalText() async throws -> String {
        var segments: [String] = []
        switch self {
        case .speech(let transcriber):
            for try await result in transcriber.results where result.isFinal {
                segments.append(String(result.text.characters))
            }
        case .dictation(let transcriber):
            for try await result in transcriber.results where result.isFinal {
                segments.append(String(result.text.characters))
            }
        }
        return SpeechSegments.joined(segments)
    }
}

/// How one dictation's final results become its transcript.
private nonisolated enum SpeechSegments {
    /// `segments` back to back, as Apple writes them, except between two in Chinese or
    /// Japanese where the first ends without a mark: `SpeechTranscriber` cuts a Chinese
    /// dictation at a pause of about 1.5 s or more and leaves the cut unpunctuated
    /// ("其实我一直在想" + "要不要换一份工作"), which back to back reads as one run-on clause.
    /// A comma goes there ("，", or "、" beside kana), the mark Apple's
    /// `DictationTranscriber` writes for the same pause. Never a full stop: a pause is no
    /// sentence end.
    static func joined(_ segments: [String]) -> String {
        var transcript = ""
        for segment in segments {
            if let last = transcript.last(where: { !$0.isWhitespace }),
               let first = segment.first(where: { !$0.isWhitespace }),
               isWritten(last), isWritten(first) {
                transcript = String(transcript.reversed().drop(while: \.isWhitespace).reversed())
                let kana = (transcript + segment).contains(where: isKana)
                transcript += kana ? "、" : "，"
                transcript += String(segment.drop(while: \.isWhitespace))
            } else {
                transcript += segment
            }
        }
        return transcript.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A Chinese or Japanese character, not punctuation.
    private static func isWritten(_ character: Character) -> Bool {
        guard let scalar = character.unicodeScalars.first?.value else { return false }
        return (0x3041...0x30FF).contains(scalar) && scalar != 0x30FB // kana, not "・"
            || (0x3400...0x4DBF).contains(scalar)
            || (0x4E00...0x9FFF).contains(scalar)
            || (0xF900...0xFAFF).contains(scalar)
            || (0x20000...0x3134F).contains(scalar)
    }

    private static func isKana(_ character: Character) -> Bool {
        guard let scalar = character.unicodeScalars.first?.value else { return false }
        return (0x3041...0x30FA).contains(scalar)
    }
}
