# Mac companion

Use Node 26 from the project root. The daemon, CLI and stdio MCP server share one SQLite database. Agents can work directly with that database through the CLI or MCP while the phone is offline.

## Pair once

1. Connect the Mac and iPhone to the same Tailscale network. The Mac needs the `tailscale` CLI on PATH. Check `tailscale status` and allow this iPhone to reach the Mac on TCP port 8787 in your tailnet policy.
2. Run `node mac/lm.mjs install --tailscale`. It starts a per-user LaunchAgent at login. It always listens on `127.0.0.1` and checks for the Mac's active [Tailscale IPv4](https://tailscale.com/docs/concepts/ip-and-dns-addresses) every 30 seconds. It leaves the VPN settings alone.
3. Run `node mac/lm.mjs pair --copy` when connected. Paste the private pairing link on the iPhone using Universal Clipboard. Alternatively, `node mac/lm.mjs pair` prints the server and token for manual entry. Keep both the link and token private. If the address shows `127.0.0.1`, only Simulator can reach that Mac from the iPhone app.
4. Select notebooks on the phone, download the cards, then send saved attempts back to the Mac when ready. Only transcript text and attempt metadata go back.

For the iOS Simulator, install with `node mac/lm.mjs install --tailscale --simulator-speech`. This also compiles a local Apple Speech helper from the same Swift source as the phone. Use `scripts/run-simulator.sh <simulator-UDID>` for local pairing. Only the simulator build can send a clip to the loopback-only helper. The service writes it to a private temporary directory and removes it after transcription. The physical phone transcribes locally.

For foreground use, run `node mac/lm.mjs serve --tailscale` instead of installing. Omit `--tailscale` for loopback only. The HTTP API relies on the private Tailscale tunnel or loopback and requires the bearer token. Do not publish the port or forward it to a public network.

Re-run install after moving the checkout or replacing the Node executable. `node mac/lm.mjs uninstall` removes the job and keeps all data. Inspect the service with `launchctl print gui/$(id -u)/app.latentmemory.sync` and check `~/Library/Application Support/LatentMemory/sync.log` for listener errors.

## Agent workflow

Configure a local [stdio MCP](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle) server named `latentmemory`. Use the absolute Node executable from `node -p process.execPath` as the command and the absolute path to `mac/lm.mjs` followed by `mcp` as the two arguments. The server supplies instructions on connection. No HTTP token is needed for local agents.

| Agent tool | Equivalent CLI after `node mac/lm.mjs` |
| --- | --- |
| `list_notebooks` | `notebooks` |
| `find_cards` | `find --query Pin` |
| `add_card` | `add --notebook Rust --prompt 'What does pinning guarantee?' --context 'Distinguish the pointer from its target.'` |
| `list_sessions` | `sessions` |
| `review_attempts` | `review` for the latest walk, `review --pending` for all unassessed answers, or `review --card-id ID` for one card across walks |
| `assess_attempt` | `assess --attempt-id ID --feedback '…'` |

The agent should search first, propose one prompt, and save only a card you choose. Ask it to review a walk when ready. Replaying an upload keeps exactly one copy. Changing the text under the same attempt ID returns a conflict. Assessments append beside the original answer.

## Local files and tests

By default `~/Library/Application Support/LatentMemory` holds `memory.sqlite`, SQLite's WAL files and a private `token`. Use SQLite's backup command to copy a live database. To rotate a disclosed token, stop the service, move the token file away and restart the service, then pair again.

Use the same `LM_HOME` and `LM_PORT` environment variables across commands to choose a separate database and port. The installer records those values. Run `node --test mac/lm.test.mjs` for isolated checks. They use temporary directories and do not load a LaunchAgent, connect a VPN or change the clipboard.
