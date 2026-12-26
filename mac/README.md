# Connect a coding agent to a personal Space

Run commands from the root of the Spaces checkout. Use Node 26 and npm. Sync runs directly over HTTPS. The Mac can be asleep during a walk. OAuth temporarily opens a loopback listener during login. A phone can sign in independently.

1. Check the signed-in account with `./lm status`. The account host can read synced text, including evaluation notes.
2. If needed, run `./lm login <handle>`. The user approves in the browser. No password or token belongs in chat. Run `./lm status` to confirm the Space.
3. Run `./lm mcp-config`. Register its `latentmemory` stdio entry using your agent host’s MCP configuration tool. Keep this checkout available. After changing accounts, restart the MCP process.
4. Verify by listing notebooks. Ask before creating a real question. Never generate a deck to test the connection.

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
