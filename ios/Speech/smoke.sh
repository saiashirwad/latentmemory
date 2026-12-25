#!/bin/sh
# Run on macOS 26+ with an English voice. The first run may install Apple speech assets.
set -eu
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -f "$work/short.caf" "$work/pause.wav" "$work/Probe.swift" "$work/probe"; rmdir "$work"' EXIT
say -v Samantha --file-format=caff --data-format=LEI16@16000 -o "$work/short.caf" \
    'The quick brown fox jumps over the lazy dog. A flash card helps me remember what I learned today.'
say -v Samantha --file-format=WAVE --data-format=LEI16@16000 -o "$work/pause.wav" \
    'I remembered the green umbrella. [[slnc 62000]] And now I remembered the purple bicycle.'

cat > "$work/Probe.swift" <<'SWIFT'
import AVFAudio
import Foundation

@main struct Probe {
    static func main() async throws {
        let fixtures = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
        let answer = fixtures.appendingPathComponent("short.caf")
        let pause = fixtures.appendingPathComponent("pause.wav")
        let file = try AVAudioFile(forReading: pause)
        guard Double(file.length) / file.processingFormat.sampleRate > 60 else {
            throw Failure.missingPause
        }
        for (url, words) in [(answer, ["fox", "remember"]), (pause, ["umbrella", "bicycle"])] {
            let original = try Data(contentsOf: url)
            let transcript = try await HexSpeech.transcribe(url: url)
            print(transcript)
            guard words.allSatisfy({ transcript.localizedCaseInsensitiveContains($0) }) else {
                throw Failure.missingWords
            }
            guard try Data(contentsOf: url) == original else { throw Failure.recordingModified }
        }

        // Resume into a new file, as the iPhone does after an interruption.
        let first = try Data(contentsOf: answer)
        let second = try Data(contentsOf: pause)
        let scratch = try await Recording.withAudio([answer, pause]) { input in
            let total = (Recording.duration(answer) ?? 0) + (Recording.duration(pause) ?? 0)
            guard let duration = Recording.duration(input), abs(duration - total) < 0.001 else {
                throw Failure.missingPause
            }
            let words = try await HexSpeech.transcribe(url: input).lowercased()
            print(words)
            guard let fox = words.range(of: "fox"), let bike = words.range(of: "bicycle"),
                  fox.lowerBound < bike.lowerBound else { throw Failure.missingWords }
            return input
        }
        guard !FileManager.default.fileExists(atPath: scratch.path),
              try Data(contentsOf: answer) == first,
              try Data(contentsOf: pause) == second else { throw Failure.recordingModified }
    }

    enum Failure: Error { case missingPause, missingWords, recordingModified }
}
SWIFT
xcrun swiftc -swift-version 5 -target "$(uname -m)-apple-macosx26.0" HexSpeech.swift Recording.swift "$work/Probe.swift" -o "$work/probe"
"$work/probe" "$work" -AppleLanguages '(en-US)'
