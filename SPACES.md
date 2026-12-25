# Can a personal Space be the backend?

**Yes, for an app like a notebook. Give each audience its own Space.** A user can sign in, save a note on their existing host and open it from another device. Neither a developer database nor a running Mac is needed. The host can read the data. If even the host must be unable to read it, use a different trust model.

The most consequential test used two collections in one Space. An agent granted writes to the first collection was denied writes to the second. **The same agent could read both**, including the full Space repository export. A different Space key returned HTTP 403. Keep your private journal and agent inbox in different Spaces. A thread ID, notebook name or collection filter cannot enforce that separation.

## Try a second app locally

With Node 26 and npm, run these commands from the root of this branch. The test creates a disposable identity, signs in, writes two notes, edits one, reads two pages, deletes one note, starts a new client and checks the remaining note.

```sh
npm ci --prefix mac --ignore-scripts
npm ci --prefix tests/at-pds
node --test mac/personal-space.test.ts
npm test --prefix tests/at-pds
```

Start with the [second app](mac/personal-space.test.ts). It uses the same two TypeScript modules as Latent Memory. [personal-oauth.ts](mac/personal-oauth.ts) handles the browser, identity, DPoP, refresh and local credential storage. [personal-space.ts](mac/personal-space.ts) handles permissions, personal-policy checks, pagination and CRUD. Dependencies are pinned in [mac/package-lock.json](mac/package-lock.json). Only the test harness supplies local identity resolution, simulated consent or a disposable password. Leave those overrides out of a real app.

## How to draw the system

```text
 iPhone                       User's AT host                    Agent
 ┌──────────────────┐        ┌─────────────────────────┐       ┌───────────────────┐
 │ Keychain session │ OAuth  │ Account and personal     │ OAuth │ Separate session  │
 │ Drafts and audio │◀──────▶│ Space on the user's PDS │◀─────▶│ CLI or stdio MCP  │
 │ Cache and outbox │ XRPC   │ Questions, walks, reads │ XRPC  │ In-memory queries │
 └──────────────────┘        └─────────────────────────┘       └───────────────────┘
```

1. **Resolve the account.** The human types a handle. The client verifies its stable account identifier (DID), discovers the personal data server (PDS) and its authorization server, and checks that the consenting account is the one requested. The handle and host can change. A DID is the durable account boundary.
2. **Ask for a specific grant.** Each client obtains its own [OAuth session](https://atproto.com/specs/oauth). The phone and Mac exchange no credentials. The phone uses Safari and Keychain. The Node client uses the official OAuth SDK and a private session file. A token and its DPoP key let the client make authorized requests. DPoP protects token use. It gives no confidentiality against the host.
3. **Open an explicit Space.** The reference is `at:space/<authority-DID>/<space-type>/<space-key>`. In this app the account is both authority and writer. The key is `personal`. The policy `com.atproto.personalspace.policy` determines access. The key's name alone guarantees nothing. Verify the policy and account before writing. Latent Memory creates a Space only at sign-in or setup.
4. **Write records under the account.** Each record has a collection identifier, a stable key and a typed value. Use [Space operations](https://atproto.com/guides/spaces-data) for every record. A file needs a blob upload and a link from a Space record. Never retry a failed Space write via the public repository API.
5. **Read the remote library.** Both clients read the user's Space directly. No relay, indexer or developer server is required for one person's library. An app that needs a shared search index, webhooks or unattended processing may still need a service. Every service with access adds another place that could retain a copy.

## A minimal client

Pick identifiers under a domain you control and an isolated credential directory. This example uses the special localhost OAuth client for development. Ask for update and delete only if your app really offers those actions. The SDK presents the authorization request in the browser. Run access to user data only after approval.

```ts
import {Effect} from 'effect'
import {personalOAuth} from './personal-oauth.ts'
import {personalSpace, spaceScope} from './personal-space.ts'

const notes = {spaceType: 'com.example.journal', skey: 'mine', collection: 'com.example.note'}
const scope = spaceScope(notes, ['read_self', 'create', 'update', 'delete'], true)
await using auth = personalOAuth({home: '/absolute/private/session-directory', port: 48139, scope})
const account = auth.active() ? await auth.restore() : await auth.login('your.handle')
const journal = personalSpace(account, notes)

await Effect.runPromise(Effect.gen(function* () {
  yield* journal.open(true) // only on explicit setup
  yield* journal.create('saturday', {text: 'Walk to the museum'})
  yield* journal.put('saturday', {text: 'Cycle to the museum'})
  const note = yield* journal.get('saturday')
  return note.text
}))
```

Use `journal.list()` for all pages and `journal.remove('saturday')` for an explicit deletion. A duplicate create fails. On an uncertain network result, read the existing value before declaring the retry successful. A put can create or replace a record. If two devices can edit the same item, choose how to reconcile competing updates. This example provides no automatic merging.

Replace the placeholder identifiers and publish your own [Lexicons](https://atproto.com/guides/lexicon) before distributing a real client. These experiments use application validation and `validate: false` for unpublished types. Some hosts can decline the [localhost development exception](https://atproto.com/specs/oauth). A distributed app should publish client metadata on an HTTPS domain, register redirects and test recovery on the providers it supports.

## What the reference server actually did

These are measured results from disposable accounts on `@atproto/pds 0.7.3`. Each test runs against a fresh loopback server. Your provider can impose other limits.

| Question | Observed result |
| --- | --- |
| Can public clients read a private record? | Anonymous Space access failed. The public collection was empty. App passwords failed too. |
| Can an agent add without being able to edit or delete? | Yes. The restricted grant could create. Replacing an existing record, deleting it, clearing the repo and deleting the Space each returned 403. |
| Does a collection scope hide other collections? | No on this server. Both direct reads and the Space archive exposed the other collection. A separate Space key denied access. |
| Can I take my data with me? | The authenticated `getRepo` request returned a STAR archive. Download blobs separately. The app also offers a plain JSON collection export. |
| What fits in one write? | A complete 1,000,000-byte JSON request succeeded. 1,000,001 bytes returned 413. This includes keys and envelope. Measure UTF-8 bytes. The separate encoded-record ceiling is 1 MiB. |
| How much can I list? | The tested record and blob APIs accepted 1,000 items per page, refused 1,001. Follow cursors. No total account quota was established. |
| How large can a file be? | On this host 5,242,880 bytes succeeded. One more byte failed. MIME permissions also matter. Check the host's advertised limit. [File experiments](tests/at-pds/BLOBS.md) |
| Can I remove a note? | Yes. Two deletes succeeded and the subsequent get returned `RecordNotFound`. |
| Can I erase a library? | `clearRecords` removed the account's entries and preserved the personal Space. `deleteSpace` removed the Space. Recreating the same key yielded an empty library. |

Reproduce [record and access tests](tests/at-pds/lifecycle.test.ts), [blob tests](tests/at-pds/blobs.test.ts), [authentication and visibility tests](tests/at-pds/fixture.test.ts) and [CLI/MCP tests](mac/at.test.ts). Compare the [official overview](https://atproto.com/specs/space), [private app tutorial](https://atproto.com/guides/private-app-tutorial) and [permission model](https://atproto.com/specs/permission). Access behavior can change during the beta. Re-run the tests when upgrading the server.

## What deletion means

- **A record** is an entry under a key. Deleting it removes that entry from the repository. If other records point to it, your app must handle those relationships.
- **A file** is addressed by its contents. Remove the records referencing its blob, or replace them without the link. Another record can still expose the same bytes. A public reference made our synthetic file publicly downloadable. Removing the last reference stopped downloads in our test. Physical garbage collection and backup retention are separate questions.
- **A grant** lets a client access a Space. Signing out the Node client stopped its SDK session and left another client's data accessible. The iPhone removes the local credential. Revoke other sessions through the account provider. An already downloaded transcript, model input, Git export or provider backup cannot be recalled by revoking access.
- **A local cache** can outlive both a grant and a remote deletion. Latent Memory retains history to protect unsent work. Sign-out hides the account's cache. Delete the app to remove its local container, after checking the outbox and preserving any recordings you want. The app has no remote wipe feature.

## Decisions for Latent Memory

The app keeps its original questions, replies, feedback and read receipts as immutable entries. Each finished walk is one record. A retry compares the existing walk with the complete proposed batch. A missing or changed source question holds that walk on the phone. The phone continues receiving unrelated questions. A personal Space is the shared source of truth. An unfinished recording, an offline draft, or an answer waiting for a successful write may exist only on the phone.

Both clients receive `read_self`, `create` and permission to create this Space. They cannot overwrite or delete its entries using that grant. Only the disposable notes example requests edit and delete. The agent's thread filter decides which replies to show. If two agents must be unable to read each other's data, allocate different Space keys and issue separate grants. A single MCP process with access to the entire library cannot provide that boundary.

A two-minute raw recording fits the test host's file limit. Five minutes at 16 kHz mono PCM needs about 9.6 MB. Keeping audio local avoids sending a person's voice and avoids that file ceiling. If a future app needs voice backup, make it opt-in, compress before upload, test recovery and provide deletion across every reference.

For a large library, replace the full scan with a local projection keyed by DID, Space and revision. Reconcile deleted records and test restore from an empty device. Keep the export path independent of that cache. For highly sensitive material, decide who holds encryption keys and how recovery works before collecting it.
