# Latent Memory · Spaces

**Usually I prompt my coding agent. Here, it prompts me.**

Tell an agent, “Keep building. Leave anything that needs my judgment for my walk.” It can leave a question with a quote and a short explanation of what depends on the answer. On the walk, talk for as long as you need. Edit an answer or change your mind. **End walk** releases the finished answers together.

The iPhone and your agent sign in independently to the same AT Protocol account. Your personal Space on your data server holds the questions and finished walks. The Mac can be asleep.

[Read the reference for building another app](SPACES.md) · [See how a walk works](DESIGN.md) · [Explore file storage tests](tests/at-pds/BLOBS.md)

## Try it

Use a Mac with Node 26, npm, Blood 0.0.19 and Xcode with iOS 26 or later. The CLI installs its pinned Node dependencies on first use. Sign in to Xcode, connect an unlocked iPhone with Developer Mode enabled, and run these commands in this checkout. Substitute your handle.

```sh
./lm login you.bsky.social
./lm iphone
./lm mcp-config
```

1. Approve the requested account in your browser. Login opens or creates its personal Latent Memory Space. Use a test account until you understand the privacy model.
2. Open **LM Space**, the mint icon. Sign in with the same handle. To try it without an account, close the sheet. Tap the notebook name. Choose a topic, then pick one question or tap **Start walk**. Signed-in questions appear first, with samples under **Demo topics**. There are 39 demo questions across nine topics, from databases and AT Protocol to everyday puzzles. Reopen sign-in through the question menu → **Personal Space**.
3. Register the **latentmemory** entry printed by the third command in your agent host. [Agent setup and CLI examples](mac/README.md).
4. Ask the agent to leave one question. Open the app, or tap **Sync now**. Record or type, save, then end the walk. Ask the original agent to read its replies.

Your account host can read the synced text. A personal Space keeps it off the public feed. Audio, unfinished answers and demo data stay on the iPhone. Offline text and cached history stay on the device across sign-out. Reconnecting the same account makes them available again.

## One Mac sign-in for your agents

The CLI, direct MCP server and local Executor share a saved AT grant. Run `./lm executor` to register or check an existing sign-in with Executor 1.6.12. See [Executor setup](mac/README.md#executor-on-this-mac) for a fresh install. The iPhone signs in separately.

## Study on a walk

Tap **Hint** for a nudge. Once you’ve spoken or typed an answer, tap **Reference answer** to compare it. You can also reopen it in **Answer history**. Open-ended prompts can leave both fields out.

The app renders Markdown and supported Mermaid diagrams offline. It shows unsupported diagrams as code and keeps links and images as text. Your reply stays plain text. Xcode bundles the renderer and its licenses from the pinned packages in `renderer/` on the first build.

## Status and exit

- `./lm status` verifies the personal policy and account. After an intentional deletion, `./lm setup` explicitly recreates an empty Space. Routine sync never does.
- `./lm export` prints a JSON snapshot of the app collection. It includes private text. For a new file in a trusted directory, use `(umask 077 && set -C && ./lm export > walks.json)`. Keep it out of public repositories.
- `./lm logout` signs out the agent client. Sign out of the iPhone separately. Other authorized clients retain their own grants. Signing out leaves remote data intact.

## Verify without a real account

Install the dependencies in both directories. The reference PDS runs on loopback with disposable identities, synthetic questions and a private test consent endpoint. The live discovery check below is optional. It resolves the public handle bsky.app and asks Bluesky for a sign-in URL without naming an account or opening the consent page.

```sh
npm ci --prefix mac --ignore-scripts
npm ci --prefix tests/at-pds
npm run check --prefix mac
npm run check --prefix tests/at-pds
npm test --prefix tests/at-pds
npm test --prefix mac
xcrun simctl list devices available
LM_AT_DISCOVERY=1 node tests/simulator.mjs <simulator-UDID>
```

The simulator suite uses Apple speech on the same Mac because simulator speech formats differ. It runs an isolated speech helper. The iPhone uses its own speech model. For an interactive test, `scripts/run-simulator.sh <simulator-UDID>` starts a temporary speech helper on loopback for one hour. The helper never receives AT tokens.

## Public sign-in details

Bluesky reads the [iPhone](https://auth.latentmemory.app/ios.json) and [Mac](https://auth.latentmemory.app/mac.json) registrations. Each callback goes to a temporary listener on the device that started sign-in. The Cloudflare deployment serves two public files. It receives no sign-in codes, tokens, questions or answers. Disposable tests use the [localhost development exception](https://atproto.com/specs/oauth).

Run `node mac/verify-auth.ts` to compare the published files with the checkout and check that Bluesky accepts both authorization requests. It stops before consent. Only maintainers updating the registrations need to deploy anything. From the `auth` directory, run `npm ci`, `npm run check`, `npm run plan` and `npm run deploy` with the Cloudflare profile for latentmemory.app. The Alchemy stack manages only the auth subdomain.

## Current limits

The app NSIDs are provisional and their Lexicons have not been published.

The current client reads the full collection on sync. The agent rebuilds a temporary in-memory view per call. Start with a small library. The phone caps the encoded walk at 960 KiB to fit the test server's write limit. File uploads and destructive operations are restricted to [disposable examples](SPACES.md). There is no unattended production service to deploy.
