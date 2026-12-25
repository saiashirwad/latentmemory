import AVFAudio
import Foundation

/// An interruption ends a CAF file. On resume, keep the original and capture
/// another one. Recognition needs a continuous input so even a silent first
/// clip can be followed by a spoken answer.
nonisolated enum Recording {
    static func duration(_ url: URL) -> TimeInterval? {
        guard let file = try? AVAudioFile(forReading: url), file.processingFormat.sampleRate > 0 else { return nil }
        return Double(file.length) / file.processingFormat.sampleRate
    }

    static func withAudio<T>(_ urls: [URL], perform: (URL) async throws -> T) async throws -> T {
        try Task.checkCancellation()
        guard let first = urls.first else { throw HexSpeech.Failure.empty }
        if urls.count == 1 { return try await perform(first) }

        let scratch = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString + ".caf")
        defer { try? FileManager.default.removeItem(at: scratch) }
        try join(urls, into: scratch)
        try Task.checkCancellation()
        return try await perform(scratch)
    }

    /// Each clip comes from our mono PCM recorder. Copy bounded chunks to
    /// keep memory use independent of the length of the walk.
    private static func join(_ urls: [URL], into url: URL) throws {
        let first = try AVAudioFile(forReading: urls[0])
        let output = try AVAudioFile(forWriting: url, settings: first.fileFormat.settings)
        defer { output.close() }
        guard let buffer = AVAudioPCMBuffer(pcmFormat: output.processingFormat, frameCapacity: 16_000) else {
            throw CocoaError(.fileWriteUnknown)
        }
        for clip in urls {
            let input = try AVAudioFile(forReading: clip)
            guard input.processingFormat == output.processingFormat else { throw CocoaError(.fileReadCorruptFile) }
            while input.framePosition < input.length {
                try Task.checkCancellation()
                try input.read(into: buffer)
                guard buffer.frameLength > 0 else { throw CocoaError(.fileReadCorruptFile) }
                try output.write(from: buffer)
            }
        }
    }
}
