# Latent Memory

Choose a question with an agent. Take it on a walk. Tell the story in your own words. Ask an agent to compare your answers when you’re back.

## Try it

Open `LatentMemory.xcodeproj`, select **LatentMemory** and run on an arm64 iPhone running iOS 26 or later. The build uses Blood 0.0.19 from `~/.blood/bin` or PATH. XcodeGen is only needed to regenerate the checked-in project after editing `project.yml`. For a physical iPhone, select your development team under Signing & Capabilities and run on the connected device.

For Simulator on Apple silicon with macOS 26+, run `node mac/lm.mjs install --tailscale --simulator-speech` and then `scripts/run-simulator.sh <simulator-UDID>`. This pairs the app with loopback and launches it. The simulator reported no compatible audio formats even after downloading the speech model. [Hex also documents the simulator limitation](https://github.com/anomalyco/hex/blob/dc93eb5d5ed7316f13b5bd486a74bc6b70589949/ios/docs/verification.md). The simulator build sends the recording to the same Mac over authenticated loopback. The Mac runs the same Swift speech adapter and removes the temporary file. This endpoint is disabled on Tailscale. Physical iPhone builds contain no audio upload path.

Three sample Rust questions are available immediately. They are separate from your notebooks. Demo answers are only visible on the phone.

1. On a physical iPhone, open the notebook menu and choose **Prepare offline speech** while online. This checks for and, if necessary, downloads Apple’s language assets. Try a recording before going offline.
2. Tap **Record answer**, talk, then stop. Replay or edit the transcript. **Save answer** commits the text to SQLite and removes the recording. You can also type, skip the question, or end the walk from the notebook menu. There’s no rating step.
3. If speech recognition fails, choose **Keep for later**. The audio stays on the phone. Open **Answer history** to replay and retry. For a manual transcript, type what you heard and use **Remove** → **Delete audio and keep text** before saving.
4. The sync button lets you choose notebooks to download and send saved answers separately. Keep your Mac awake for these two actions. You can answer questions with both devices disconnected.

## Connect your own notebooks

The [Mac companion](mac/README.md) provides the CLI, MCP and a login service. The default port is 8787. The service always binds loopback and optionally follows an active Tailscale IPv4 address. There’s no public endpoint, Git sync or cloud transcription.

```sh
node mac/lm.mjs install --tailscale --simulator-speech
node mac/lm.mjs pair --copy
```

Use Node 26. Omit `--simulator-speech` for phone-only use. Connect both devices to the same tailnet before copying the link. [Install Tailscale on iPhone](https://tailscale.com/docs/install/ios) if needed. In **Sync with Mac**, paste the private link into **Pairing link or token**, check the server and tap **Connect to Mac**. A real phone needs the Mac’s 100.x address. Simulator can use 127.0.0.1. Keep the link private. The token goes into Keychain. Each server address has a separate local library and outbox.

For agents, configure the local stdio command `node /absolute/path/to/mac/lm.mjs mcp`. An agent can call the tools without the sync service running. Try asking an agent one of these questions.

- “Is there already a question about Rust Pin? If not, propose one that tests the reason for the guarantee.”
- “Save the second wording. Include our self-referential example in the context.”
- “Review my latest walk. Compare each answer with my previous explanations. Quote the evidence, flag possible transcription errors and save your feedback.”

Only the agent sees evaluation context during review. Assessments append to attempts and never replace a transcript. Nothing automatically sends a session to an LLM. The agent you ask to review it may receive the text through its model provider.

## Boundaries

- **Blood** selects up to ten questions, alternating unseen and least recently attempted prompts. It determines which actions are available during capture. The Xcode build compiles a native static library and uses Blood’s generated C header for Swift.
- **SwiftUI** hosts the iPhone interface. [Hex’s MIT-licensed iOS code](https://github.com/anomalyco/hex/tree/dc93eb5d5ed7316f13b5bd486a74bc6b70589949/ios) was adapted for microphone capture, local Apple Speech analysis and segment joining. The separate Hex app and keyboard aren’t needed. This build omits Parakeet.
- **SQLite on the phone** stores downloaded cards, the current draft, deferred recordings and attempts. Each answer has a stable ID. Saving commits the attempt and removes the draft in one transaction. The outbox marks an attempt sent only after the Mac acknowledges the same ID.
- **Node and SQLite on the Mac** accept identical retries and reject rewrites. `~/Library/Application Support/LatentMemory` contains the database, token and service log. To remove the login service without deleting data, run `node mac/lm.mjs uninstall`.

## Verify

```sh
(cd core && blood check && blood lint && blood test)
node --test mac/lm.test.mjs
ios/Storage/Tests/run.sh
ios/Speech/smoke.sh
xcrun simctl list devices available
node tests/simulator.mjs <simulator-UDID>
```

The speech smoke test uses the macOS Samantha voice, including a 62-second pause. The simulator suite uses a separate synthesized file, the Mac speech host, isolated test storage, an ephemeral database, real Keychain and HTTP. Running the speech test on a physical iPhone exercises Apple Speech directly. Test the microphone, screen lock, audio route and tailnet on a real phone.
