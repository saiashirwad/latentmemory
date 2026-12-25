# Disposable AT Protocol Personal Data Server

Run with Node 26, npm and the native build tools for better-sqlite3.

```sh
cd tests/at-pds
npm ci
npm run check
npm test
node serve.ts
```

The last command prints a path to a temporary, owner-only JSON file containing
`service`, `identifier`, `password`, `did` and `plcDirectoryUrl`. Use this test
account for local integration only. The default server address is
`http://127.0.0.1:25836`. Set `LM_TEST_PDS_PORT=0` for an independent run on
a free port. Stop it with Ctrl+C or SIGTERM to remove the temporary directory.

The server runs the reference PDS, including its repository, authorization
checks and OAuth provider. The only stand-in is a loopback DID directory
supporting signed account creation and lookup. No public registration, relay
or Bluesky AppView is involved. The PDS issues its own OAuth URLs at
`http://localhost:<port>`. The account starts with no Latent Memory data.

The integration test checks that a full test session can create and read a
personal Space, that anonymous and app-password sessions cannot read it, and
that the collection stays empty in the public repository.
