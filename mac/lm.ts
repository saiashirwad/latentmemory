import {execFileSync} from 'node:child_process'
import {existsSync, mkdirSync, realpathSync, symlinkSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {NodeRuntime} from '@effect/platform-node'
import {Context, Effect, Layer, Schedule, Schema} from 'effect'
import {invoke, runMCP} from './agent.ts'
import {installIPhone} from './iphone.ts'
import {launchAgent} from './launchd.ts'
import {buildSpeechHost, simulatorSpeech} from './simulator.ts'
import {openStore, type Store} from './store.ts'
import {pairingToken, serve, tailnetIP} from './sync.ts'

process.umask(0o077)
const home = resolve(process.env.LM_HOME || join(homedir(), 'Library/Application Support/LatentMemory'))
const port = Number(process.env.LM_PORT ?? 8787)
const mcp = {command: process.execPath, args: [import.meta.filename, 'mcp'], env: {LM_HOME: home}}

class Database extends Context.Service<Database, Store>()('lm/Database') {}
const database = Layer.effect(Database, Effect.acquireRelease(Effect.try(() => {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid LM_PORT')
  mkdirSync(home, {recursive: true, mode: 0o700})
  return openStore(join(home, 'memory.sqlite'))
}), db => Effect.sync(() => db.close())))

// Probe with a disposable invitation. A different daemon on this port never
// receives the pairing token, or any of the user's notebook contents.
function check(store: Store, server: string) {
  return Effect.acquireUseRelease(
    Effect.sync(() => store.pairing.invite(server)),
    ({link}) => Effect.tryPromise(async () => {
      const key = new URL(link).searchParams.get('code')
      const result = await fetch(server + '/v1/pair', {
        method: 'HEAD', headers: {authorization: 'Bearer ' + key}, redirect: 'error', signal: AbortSignal.timeout(2000),
      })
      return result.status === 204
    }).pipe(Effect.orElseSucceed(() => false)),
    ({id}) => Effect.sync(() => store.pairing.cancel(id)),
  )
}

const diagnose = Effect.gen(function*() {
  const db = yield* Database
  const ip = yield* Effect.promise(tailnetIP)
  const server = ip && `http://${ip}:${port}`
  const loopback = yield* check(db, 'http://127.0.0.1:' + port)
  const reachable = server ? yield* check(db, server) : false
  const folder = db.library.current()?.folder
  const library = db.library.health()
  const healthy = library === 'available' || library === 'unconfigured'
  return {
    library,
    folder, git: !!folder && existsSync(join(folder, '.git')),
    loopback, tailscale: ip ?? null, ready: reachable && healthy, pairedDevices: db.pairing.list().length,
    next: !healthy ? 'Restore the library folder and run lm setup to repair missing records.' :
      !loopback ? 'Run lm setup to start the Mac service.' :
      !ip ? 'Connect this Mac to Tailscale and check tailscale status.' :
      !reachable ? 'Check the login service and run lm doctor again in ten seconds.' :
      'Use lm pair to connect an iPhone on this tailnet.',
  }
})

const pair = (options: Record<string, unknown>) => Effect.gen(function*() {
  const db = yield* Database
  const status = yield* diagnose
  if (!status.ready) return yield* Effect.fail(new Error(status.next))
  if (options.copy && options.terminal) return yield* Effect.fail(new Error('Choose --copy or --terminal.'))
  const server = 'http://' + status.tailscale + ':' + port
  const {link} = db.pairing.invite(server)
  yield* Effect.try(() => {
    if (options.copy) {
      execFileSync('/usr/bin/pbcopy', {input: link})
      console.log('Copied a single-use invitation. Paste it in Sync with Mac within five minutes.')
    } else {
      const terminal = options.terminal || (process.stdout.isTTY && !options.window && process.stdout.columns >= 60)
      if (terminal) console.log('Scan with iPhone Camera, then confirm ' + server + ' in Latent Memory. Expires in five minutes.')
      execFileSync('/usr/bin/swift', [join(import.meta.dirname, 'Pair.swift'), ...(terminal ? ['--terminal'] : [])],
        {input: link, stdio: ['pipe', 'inherit', 'inherit']})
    }
  })
})

// Avoid overwriting an unrelated command. A custom LM_HOME needs its own
// environment, so it gets an absolute command in mcp-config only.
function linkCLI() {
  const command = resolve(import.meta.dirname, '../lm')
  if (process.env.LM_HOME) return command
  const bin = join(homedir(), '.local', 'bin')
  const alias = join(bin, 'lm')
  try {
    mkdirSync(bin, {recursive: true})
    if (!existsSync(alias)) symlinkSync(command, alias)
    return realpathSync(alias) === command ? alias : command
  } catch { return command }
}

function install(speech: boolean, tailscale: boolean, install = true) {
  return Effect.tryPromise(async () => {
    if (speech) buildSpeechHost()
    await launchAgent({speech, install, tailscale, home, port})
  })
}

// Blood derives command parsing and the JSON wire representation from the
// same enum. Unit variants are strings. Optional fields arrive as null.
function decodeCommand(raw: string) {
  if (raw === 'mcp') return {command: 'Mcp', args: {} as Record<string, unknown>}
  const input = JSON.parse(raw)
  if (typeof input === 'string') return {command: input, args: {} as Record<string, unknown>}
  const command = Object.keys(input)[0]
  const args = Object.fromEntries(Object.entries(input[command]).filter(([, value]) => value !== null)
    .map(([k, v]) => [k.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase()), v]))
  return {command, args}
}

const program = Effect.gen(function*() {
  const {command, args} = yield* Effect.try(() => decodeCommand(process.argv[2]))
  const db = yield* Database
  const speech = args.simulatorSpeech === true
  const tailscale = args.tailscale === true
  switch (command) {
    case 'Serve': return yield* serve(db, pairingToken(home), port, tailscale, speech ? simulatorSpeech : null)
    case 'Setup': {
      const folder = args.folder === undefined ? db.library.current()?.folder ?? join(homedir(), 'LatentMemory')
        : resolve(Schema.decodeUnknownSync(Schema.NonEmptyString)(args.folder))
      const profile = yield* Effect.try(() => db.library.setup(folder, args.git === true))
      if (args.localOnly) return {...profile, mcpServers: {latentmemory: mcp}}
      yield* install(speech, true)
      const status = yield* diagnose.pipe(Effect.repeat({until: s => s.ready || (s.loopback && !s.tailscale), times: 10, schedule: Schedule.spaced('250 millis')}))
      return {...status, cli: linkCLI(), mcpServers: {latentmemory: mcp}}
    }
    case 'Iphone': {
      const option = Schema.optionalKey(Schema.NonEmptyString)
      const settings = yield* Schema.decodeUnknownEffect(Schema.Struct({device: option, team: option, bundleId: option}))(args)
      yield* installIPhone(settings)
      return yield* pair({})
    }
    case 'Doctor': return yield* diagnose
    case 'Pair': return yield* pair(args)
    case 'Snapshot': return yield* Effect.try(() => db.library.snapshot())
    case 'Devices': return db.pairing.list()
    case 'Revoke': return {revoked: db.pairing.revoke(Schema.decodeUnknownSync(Schema.String)(args.id))}
    case 'Install': return yield* install(speech, tailscale)
    case 'Uninstall': return yield* install(false, false, false)
    case 'McpConfig': return {mcpServers: {latentmemory: mcp}}
    case 'Mcp': return yield* runMCP(db)
    default: return yield* invoke(db, command, args)
  }
})

NodeRuntime.runMain(program.pipe(
  Effect.provide(database),
  Effect.scoped,
  Effect.tap(value => Effect.sync(() => { if (value !== undefined) console.log(JSON.stringify(value, null, 2)) })),
  Effect.catch(error => Effect.sync(() => {
    const reason = error && 'cause' in error && error.cause instanceof Error ? error.cause : error
    console.error(reason.message)
    process.exitCode = 1
  })),
))
