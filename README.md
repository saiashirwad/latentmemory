# Latent Memory · Spaces

**Usually I prompt my coding agent. Here, it prompts me.**

Tell an agent, “Keep building. Leave anything that needs my judgment for my walk.” It can leave a question with a quote and a short explanation of what depends on the answer. On the walk, talk for as long as you need. Edit an answer or change your mind. **End walk** releases the finished answers together.

The iPhone and your agent sign in independently to the same AT Protocol account. Your personal Space on your data server holds the questions and finished walks. The Mac can be asleep.

[Read the reference for building another app](SPACES.md) · [See how a walk works](DESIGN.md) · [Explore file storage tests](tests/at-pds/BLOBS.md)

## Try it

[Sign in on the web](https://latentmemory.app/) with Bluesky or your AT Protocol handle. If your provider supports Spaces and you don’t have one yet, choose **Create my Space**. Use the same account on your iPhone and Mac. Each client keeps its own sign-in.

At your desk, type or use your computer’s dictation. Choose a topic to jump to a question, or use the arrows to move between questions. **Finish walk** saves all your replies together on this device. The site syncs them to your Space right away if it can, or when you reconnect or reopen the site. If you previously gave the website read-only access, choose **Allow replies** once before finishing.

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

## Website and sign-in

Cloudflare serves the [website](https://latentmemory.app/), the [web registration](https://latentmemory.app/client-metadata.json), and the [iPhone](https://auth.latentmemory.app/ios.json) and [Mac](https://auth.latentmemory.app/mac.json) registrations. The native apps receive their callbacks on the device. The web client reads the OAuth callback from the URL fragment, keeps its session in browser storage and contacts the account host directly. [Privacy](https://latentmemory.app/privacy)

The website can create your personal Space on request, read the app collection and append a walk. It cannot edit or delete records. After restoring your session, it shows cached questions for that account and checks the owner, personal policy and record versions in the background. When versions change, it fetches the collection directly from your provider. This can include transcripts and feedback.

The browser keeps prompts and visible context in local storage. It discards a question cache older than seven days when you return. Drafts and finished walks awaiting sync are stored separately by account. Only finished walks sync. A confirmed upload removes its local copy. If a question changed or closed, the site returns the reply to drafts for you to review. Clearing browser data can erase unsynced work.

Astro builds the static website in `auth/site/`. Its pages and shared layout live in `auth/src/pages/` and `auth/src/layouts/`. A Svelte island manages the session, account setup and question editor. The illustrated phone and park use Astro components with a separate animation loop timed to the recording.

For local development, run `npm ci --prefix auth` and `npm run dev --prefix auth -- --port 5190`. Open [the walk](http://127.0.0.1:5190/), [the sign-in preview](http://127.0.0.1:5190/signing-in), or [the phone](http://127.0.0.1:5190/phone). The local Astro config adds the [scene studies](auth/previews/walks/art-direction.md) and loopback OAuth. Use `npm run build:previews --prefix auth` for a separate static preview build. The release command `npm run build:web --prefix auth` uses the production OAuth registration.

Maintainers can run the browser test with Chrome, Node 26 and the Mac and disposable PDS dependencies installed as above. It uses an isolated account on loopback. Only the last two checks use the live registrations. They stop at sign-in, before consent.

```sh
npm ci --prefix auth
npm run check --prefix auth
npm test --prefix auth
node auth/verify-web.ts
node mac/verify-auth.ts
```

To publish, run `npm run plan` and `npm run deploy` from `auth/` with the Cloudflare profile for latentmemory.app. Alchemy manages the static site, its apex route and HTTPS redirect, and the native metadata subdomain. The apex route takes precedence over the previous landing page and leaves the API subdomain alone.

## Current limits

The app NSIDs are provisional and their Lexicons have not been published.

The current client reads the full collection on sync. The agent rebuilds a temporary in-memory view per call. Start with a small library. The phone caps the encoded walk at 960 KiB to fit the test server's write limit. File uploads and destructive operations are restricted to [disposable examples](SPACES.md). There is no unattended production service to deploy.
