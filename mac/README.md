# Connect a coding agent to a personal Space

Run commands from the root of the Spaces checkout. Use Node 26 and npm. Sync runs directly over HTTPS. The Mac can be asleep during a walk. OAuth temporarily opens a loopback listener during login. A phone can sign in independently.

1. Check the signed-in account with `./lm status`. The account host can read synced text, including evaluation notes.
2. If needed, run `./lm login <handle>`. The user approves in the browser. No password or token belongs in chat. Run `./lm status` to confirm the Space.
3. Run `./lm mcp-config`. Register its `latentmemory` stdio entry using your agent host’s MCP configuration tool. Keep this checkout available. After changing accounts, restart the MCP process.
4. Verify by listing notebooks. Ask before creating a real question. Never generate a deck to test the connection.

## Executor on this Mac

Use [Executor 1.6.12](https://github.com/UsefulSoftwareCo/executor/tree/v1.6.12) for its local stdio integration. These instructions target its local daemon on `localhost:4788`. The v2 beta has a different app model.

```sh
npm install -g executor@1.6.12
./lm executor you.bsky.social
```

If you already signed in with `./lm login`, just run `./lm executor`. The command registers this checkout as the local `latentmemory` integration, confirms the add-server prompt for that exact command, and verifies all nine tool names. Repeating it checks the existing registration. It leaves other integrations and approval policies alone.

Point your MCP client at `executor mcp --mode passthrough --no-artifacts` using the local Executor profile. Executor starts on demand. Use its `search` tool with integration `latentmemory`, then `invoke` with the returned tool ID. To check the connection from a shell, run this read-only command.

```sh
executor call tools latentmemory org default list_notebooks '{}' --base-url http://localhost:4788
```

Executor stores the launch command and the path to the Mac sign-in. Its default connection uses no extra credential. The child process reads the same OAuth session as `./lm` and refreshes it on demand. Concurrent clients coordinate refresh. Treat local Executor clients as authorized to access the personal Space. Tool inputs and results go through Executor. Keep the checkout and the registered Node binary available.

The [account provider controls the lifetime of the grant](https://atproto.com/specs/oauth#tokens-and-session-lifetime). If it ends, run `./lm login your.handle` once on the Mac. The same account can reconnect without registering tools again. To switch accounts, log out, sign in to the other account, then restart any long-running MCP clients and the local Executor daemon. Sign in separately on the iPhone. If an agent host cached an older tool list, reopen its session.

## A deferred decision

Use the stable ID of the conversation asking the question. The quote, reason and optional brief are visible on the phone. Leave out secrets and unrelated code. These commands illustrate an explicitly requested question.

```sh
./lm find --thread-id project-42
./lm ask --thread-id project-42 --notebook Recorder \
  --prompt "When should I act on a tentative answer?" \
  --quote "I might change my mind ten minutes later." \
  --reason "I can leave a note or wait for your final decision."
./lm review --thread-id project-42 --pending
./lm mark-read --thread-id project-42 --attempt-id <id>
```

Read all pages before marking replies read. An answer is evidence for the conversation. It grants no permission to act. If a reply also settles another question, confirm with the owner before using `resolve`. The thread filter is for routing. A client with the same Space read grant can access all its threads.

## Recall

Search first. Offer one focused prompt and wait for approval. Put private evaluation notes in `--context`. When asked to assess, compare the learner's own words across walks and cite specific gaps. Flag possible transcription errors. Never ask for a confidence score.

```sh
./lm find --query borrowing
./lm add --notebook Rust --prompt "<approved prompt>" --context "<evaluation notes>"
./lm sessions
./lm review --pending
./lm assess --attempt-id <id> --feedback "<specific feedback>"
```

The same nine tools are available through MCP. `./lm --help` lists the command arguments. A successful write is confirmed by the PDS. Retry an interrupted write with the same inputs. Never switch to a public collection on error.

## Storage

The agent keeps OAuth credentials under `~/Library/Application Support/LatentMemoryAT` with directory mode 700 and file mode 600. Override `LM_AT_HOME` to isolate accounts. Keep that directory outside project folders and version control. The iPhone uses Keychain. The [Spaces reference](../SPACES.md) covers access, retention, limits and the reusable client.

## Hints and reference answers

On `add` and `ask`, use `--hint` for a nudge and `--answer` for the reference answer. Both are optional Markdown. MCP takes the same strings in `hint` and `answer`. Use a fenced `mermaid` block where a diagram clarifies a relationship. Leave the answer out when asking for a decision. Keep evaluation criteria in `context` on recall cards. The phone keeps the learner's own reply in `transcript` as plain text.

```sh
./lm add --notebook Databases --prompt 'Why can a replica show an old value?' \
  --hint 'Trace the write from the primary.' \
  --answer 'With **asynchronous replication**, the primary can acknowledge a write before the replica applies it.'
```
