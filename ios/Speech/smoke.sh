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
    }

    enum Failure: Error { case missingPause, missingWords, recordingModified }
}
SWIFT
xcrun swiftc -swift-version 5 -target "$(uname -m)-apple-macosx26.0" HexSpeech.swift "$work/Probe.swift" -o "$work/probe"
"$work/probe" "$work" -AppleLanguages '(en-US)'
