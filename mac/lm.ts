import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {NodeRuntime, NodeServices} from '@effect/platform-node'
import {Cause, Effect, String as Str} from 'effect'
import {commands, serveAgent} from './agent.ts'
import {authHome, fixtureAccount, library, oauth, type Account} from './at-auth.ts'
import {personalSpace} from './personal-space.ts'
import {LoginError} from './personal-oauth.ts'
import {space, spaceAgent} from './at-space.ts'
import {bundleId, installIPhone} from './iphone.ts'
import {InputError} from './records.ts'
import {configureExecutor} from './executor.ts'

process.umask(0o077)
const [command, ...args] = process.argv.slice(2)
const fixture = process.env.LM_AT_FIXTURE
const print = (value: unknown) => console.log(JSON.stringify(value, null, 2))

// Derive flags and required arguments from the same schema the MCP publishes.
function describe(action: typeof commands[number]) {
  const {properties, required = []} = action.tool.inputSchema
  const flags = Object.entries(properties ?? {}).map(([key, schema]) => ({
    key, name: Str.kebabCase(key), type: (schema as {type: string}).type, required: required.includes(key),
  }))
  const name = Str.kebabCase(action.command)
  const usage = [name, ...flags.map(option => {
    const text = '--' + option.name + (option.type === 'boolean' ? '' : ' <' + option.type + '>')
    return option.required ? text : '[' + text + ']'
  })].join(' ')
  return {action, flags, name, usage}
}

const actions = commands.map(describe)
function help() {
  console.log([
    'Latent Memory · personal AT Space',
    '  lm login <handle>  ·  setup  ·  logout  ·  status  ·  export  ·  mcp-config  ·  mcp',
    '  lm executor [handle]  ·  connect this Mac’s sign-in to local Executor',
    '  lm iphone [--team <id>] [--device <udid>]',
    ...actions.map(({usage}) => '  lm ' + usage),
  ].join('\n'))
}

function parse(item: typeof actions[number]) {
  const options = Object.fromEntries(item.flags.map(({name, type}) => [name, {
    type: type === 'boolean' ? 'boolean' as const : 'string' as const,
  }]))
  const {values} = parseArgs({args, options})
  const fields: Record<string, unknown> = {}
  for (const {key, name, type, required} of item.flags) {
    const raw = values[name]
    if (required && raw == null) throw new Error()
    if (raw == null) continue
    if (type === 'integer' && !/^\d+$/.test(String(raw))) throw new Error()
    fields[key] = type === 'integer' ? Number(raw) : raw
  }
  return fields
}

const program = Effect.gen(function*() {
  const item = actions.find(entry => entry.name === command)
  if (!command || command === '--help' || command === 'help') return help()
  if (item && args.length === 1 && args[0] === '--help') {
    return console.log('lm ' + item.usage + '\n' + item.action.tool.description)
  }
  if (command === 'iphone') {
    const usage = 'lm iphone [--team <id>] [--device <udid>]'
    if (args.length === 1 && args[0] === '--help') return console.log(usage)
    const options = {team: {type: 'string'}, device: {type: 'string'}} as const
    const settings = yield* Effect.try({
      try: () => parseArgs({args, options}).values,
      catch: () => new InputError('Usage: ' + usage),
    })
    yield* installIPhone(settings)
    return print({installed: bundleId})
  }
  const server = {command: process.execPath, args: [import.meta.filename, 'mcp'], env: {LM_AT_HOME: authHome}}
  if (command === 'executor') {
    if (args[0] === '--help') return console.log('lm executor [handle] — register or verify this Mac’s MCP server in local Executor.')
    if (args.length > 1) return yield* new InputError('Usage: lm executor [handle]')
    if (fixture) return yield* new InputError('Unset LM_AT_FIXTURE before connecting Executor.')
  } else if (!item) {
    if (!['mcp', 'mcp-config', 'setup', 'export', 'status', 'login', 'logout'].includes(command)) {
      return yield* new InputError('Unknown command. Run lm --help.')
    }
    if (args.length !== Number(command === 'login')) return yield* new InputError('Run lm --help for usage.')
  }
  if (command === 'mcp-config') {
    const env = fixture ? {LM_AT_FIXTURE: resolve(fixture)} : server.env
    return print({mcpServers: {latentmemory: {...server, env}}})
  }

  const fields = item && (yield* Effect.try({
    try: () => parse(item),
    catch: () => new InputError('Usage: lm ' + item.usage),
  }))
  let account: Account
  if (fixture) {
    if (command === 'login' || command === 'logout') {
      return yield* new InputError('Unset LM_AT_FIXTURE for OAuth.')
    }
    account = yield* Effect.tryPromise(() => fixtureAccount(fixture))
    if (command === 'mcp') return yield* serveAgent(spaceAgent(async () => account))
  } else {
    const auth = yield* Effect.acquireDisposable(Effect.try(() => oauth()))
    if (command === 'logout') {
      yield* Effect.tryPromise(() => auth.logout())
      return print({signedOut: true})
    }
    if (command === 'mcp') {
      // Start before login, then pin the first account. A long-lived agent
      // re-reads the grant on every call, including after logout.
      let did = auth.active()
      return yield* serveAgent(spaceAgent(() => {
        did ??= auth.active()
        return auth.restore(did)
      }))
    }
    const firstLogin = command === 'executor' && !auth.active()
    const handle = command === 'login' || command === 'executor' ? args[0] : undefined
    account = yield* Effect.tryPromise(() =>
      handle === undefined ? auth.restore() : auth.login(handle.replace(/^@/, '')))
    if (command === 'executor') {
      yield* space(account).open(firstLogin)
      return print(yield* configureExecutor(server, commands.map(entry => entry.tool.name)))
    }
  }

  if (command === 'export') {
    const records = yield* personalSpace(account, library).list()
    return print({format: 'latentmemory.space.v1', owner: account.did, ...library, records})
  }
  const {dispatch, open} = space(account)
  if (item) return print(yield* dispatch(item.action.command, fields))
  print(yield* open(command === 'login' || command === 'setup'))
})

// Only user-facing errors go to stderr. The MCP transport owns stdout.
NodeRuntime.runMain(program.pipe(
  Effect.scoped,
  Effect.provide(NodeServices.layer),
  Effect.tapCause(cause => Effect.sync(() => {
    if (Cause.hasInterruptsOnly(cause)) return
    const failure = Cause.squash(cause)
    const error = Cause.isUnknownError(failure) ? failure.cause : failure
    console.error(error instanceof InputError || error instanceof LoginError ? error.message :
      'Could not connect to your personal Space. Check the handle, network and login with lm status.')
  })),
), {disableErrorReporting: true})
