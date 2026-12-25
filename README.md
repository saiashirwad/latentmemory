# Latent Memory

**Usually I prompt my coding agent. Here, it prompts me.**

“Ask me about this on my next walk.”

Your agent turns the idea you picked into a question. Take it outside, think out loud, and leave as much silence as you need. When you’re back, ask your agent, “What did I miss? What can I explain better than last week?”

Latent Memory is free. You can answer offline and sync your transcripts to a folder you own.

[Read the proposal for taking open questions from coding sessions on a walk.](DESIGN.md)

## Pair your iPhone

On a Mac with Blood 0.0.19, Node 26, npm and Xcode, connect both devices to the same Tailscale network. Sign in to Xcode, enable Developer Mode on the iPhone and connect it to your Mac. From this checkout run

```sh
./lm setup --git
./lm iphone
```

**Scan the QR code** with iPhone Camera or open **Sync with Mac → Scan Mac QR code** in the app. Confirm the address, choose notebooks and tap **Sync now**. You can also pick a picture of the QR code or paste an invitation. Each code works once for five minutes. Once the app is installed, use `lm pair` for a new code. No cable is needed for sync.

**Prefer an agent to handle it?** Ask it to follow the [Mac setup guide](mac/README.md), set up a local Git library and register the MCP server. It can open the code directly on your Mac. If your library is empty, choose a question with the agent and tap **Refresh list** on the phone.

**Your data** lives in `~/LatentMemory` as plain JSON. Use `lm snapshot` for a local Git commit. There’s no remote by default. The service keeps credentials and SQLite outside the library. [Restore instructions](mac/README.md#commands-and-data) cover moving to a new Mac.

## Take a walk

Three sample Rust questions are available immediately. They are separate from your notebooks. Demo answers are only visible on the phone.

1. On a physical iPhone, open the notebook menu and choose **Prepare offline speech** while online. This checks for and, if necessary, downloads Apple’s language assets. Try a recording before going offline.
2. Tap **Record answer**, talk, then stop. Replay or edit the transcript. **Save answer** commits the text to SQLite and removes the recording. You can also type, skip the question, or end the walk from the notebook menu. There’s no rating step.
3. If speech recognition fails, choose **Keep for later**. The audio stays on the phone. Open **Answer history** to replay and retry. For a manual transcript, type what you heard and use **Remove** → **Delete audio and keep text** before saving.
4. Before a walk, tap **Sync now** to refresh selected notebooks. Afterward, tap it to send saved answers. Keep the Mac awake for sync. You can review and save answers offline.

## Work with an agent

`lm mcp-config` prints the local stdio configuration. The [same six operations](mac/README.md#agent-tools) are available through the CLI even when the sync service is stopped. Try asking an agent one of these questions.

- “Is there already a question about Rust Pin? If not, propose one that tests the reason for the guarantee.”
- “Save the second wording. Include our self-referential example in the context.”
- “Review my latest walk. Compare each answer with my previous explanations. Quote the evidence, flag possible transcription errors and save your feedback.”

Only the agent sees evaluation context during review. Assessments append to attempts and never replace a transcript. Nothing automatically sends a session to an LLM. The agent you ask to review it may receive the text through its model provider.

## Boundaries

- **Blood** selects up to ten questions, alternating unseen and least recently attempted prompts. It determines which actions are available during capture. The Xcode build compiles a native static library and uses Blood’s generated C header for Swift.
- **SwiftUI** hosts the iPhone interface. [Hex’s MIT-licensed iOS code](https://github.com/anomalyco/hex/tree/dc93eb5d5ed7316f13b5bd486a74bc6b70589949/ios) was adapted for microphone capture, local Apple Speech analysis and segment joining. The separate Hex app and keyboard aren’t needed. This build omits Parakeet.
- **SQLite on the phone** stores downloaded cards, the current draft, deferred recordings and attempts. Each answer has a stable ID. Saving commits the attempt and removes the draft in one transaction. The outbox marks an attempt sent only after the Mac acknowledges the same ID.
- **Node and SQLite on the Mac** accept identical retries and reject rewrites. `~/Library/Application Support/LatentMemory` contains the database, token and service log. To remove the login service without deleting data, run `lm uninstall`.

## Build and verify

The checked-in Xcode project targets arm64 iPhones running iOS 26+. Only regenerating the project from `project.yml` requires XcodeGen. For Simulator on Apple silicon with macOS 26+, run `./lm setup --simulator-speech` and `scripts/run-simulator.sh <simulator-UDID>`. [Hex documents a Simulator limitation](https://github.com/anomalyco/hex/blob/dc93eb5d5ed7316f13b5bd486a74bc6b70589949/ios/docs/verification.md). The simulator build can send audio over authenticated loopback to a temporary file on this Mac. The Tailscale listener disables that endpoint. Physical iPhone builds contain no audio upload path.



```sh
(cd core && blood check && blood lint && blood test)
(cd cli && blood check && blood lint && blood test)
(cd mac && npm ci --ignore-scripts && npm run check && npm test)
ios/Storage/Tests/run.sh
ios/Speech/smoke.sh
xcrun simctl list devices available
xcrun simctl bootstatus <simulator-UDID> -b
node tests/simulator.mjs <simulator-UDID>
```

The speech smoke test uses the macOS Samantha voice, including a 62-second pause. The simulator suite uses a separate synthesized file, the Mac speech host, isolated test storage, an ephemeral database, real Keychain and a temporary sync server. It decodes the terminal QR image and connects to the Mac’s Tailscale address when available, with a loopback fallback. Running the speech test on a physical iPhone exercises Apple Speech directly. Test the microphone, screen lock, audio route and tailnet on a real phone.
