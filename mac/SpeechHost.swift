import Foundation

/// Simulator has no working Apple speech runtime. Run the same adapter on
/// the local Mac. Only the transcript is written to the private stdout pipe.
@main struct SpeechHost {
    static func main() async {
        do {
            let file = URL(fileURLWithPath: CommandLine.arguments[1])
            let text = try await HexSpeech.transcribe(url: file)
            FileHandle.standardOutput.write(Data(text.utf8))
        } catch {
            FileHandle.standardError.write(Data(error.localizedDescription.utf8))
            exit(1)
        }
    }
}
