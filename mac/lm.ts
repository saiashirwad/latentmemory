import {mkdirSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {NodeRuntime} from '@effect/platform-node'
import {Context, Effect, Layer} from 'effect'
import {invoke, runMCP} from './agent.ts'
import {launchAgent} from './launchd.ts'
import {buildSpeechHost, simulatorSpeech} from './simulator.ts'
import {openStore, type Store} from './store.ts'
import {pairingToken, serve} from './sync.ts'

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
      yield* install(speech, true)
      return {mcpServers: {latentmemory: mcp}}
    }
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
