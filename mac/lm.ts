import {resolve} from 'node:path'
import {parseArgs} from 'node:util'
import {Effect} from 'effect'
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
const flag = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1-$2').toLowerCase()

// Derive flags and required arguments from the same schema the MCP publishes.
function describe(action: typeof commands[number]) {
  const {properties, required = []} = action.tool.inputSchema
  const flags = Object.entries(properties ?? {}).map(([key, schema]) => ({
    key, name: flag(key), type: (schema as {type: string}).type, required: required.includes(key),
  }))
  const name = flag(action.command)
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
  try {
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
  } catch { throw new InputError('Usage: lm ' + item.usage) }
}

async function main() {
  const item = actions.find(entry => entry.name === command)
  if (!command || command === '--help' || command === 'help') return help()
  if (item && args.length === 1 && args[0] === '--help') {
    return console.log('lm ' + item.usage + '\n' + item.action.tool.description)
  }
  if (command === 'iphone') {
    const usage = 'lm iphone [--team <id>] [--device <udid>]'
    if (args.length === 1 && args[0] === '--help') return console.log(usage)
    const options = {team: {type: 'string'}, device: {type: 'string'}} as const
    let settings
    try { settings = parseArgs({args, options}).values } catch { throw new InputError('Usage: ' + usage) }
    await Effect.runPromise(installIPhone(settings).pipe(Effect.mapError(error =>
      error instanceof InputError ? error : error.cause instanceof InputError ? error.cause :
        new InputError('Could not install the Spaces app. Check Xcode signing and device access.'))))
    return print({installed: bundleId})
  }
  const server = {command: process.execPath, args: [import.meta.filename, 'mcp'], env: {LM_AT_HOME: authHome}}
  if (command === 'executor') {
    if (args[0] === '--help') return console.log('lm executor [handle] — register or verify this Mac’s MCP server in local Executor.')
    if (args.length > 1) throw new InputError('Usage: lm executor [handle]')
    if (fixture) throw new InputError('Unset LM_AT_FIXTURE before connecting Executor.')
    await using auth = oauth()
    const firstLogin = !auth.active()
    const session = args.length ? await auth.login(args[0].replace(/^@/, '')) : await auth.restore()
    await Effect.runPromise(space(session).open(firstLogin))
    return print(await Effect.runPromise(configureExecutor(server, commands.map(entry => entry.tool.name))))
  }
  if (!item && !['mcp', 'mcp-config', 'setup', 'export', 'status', 'login', 'logout'].includes(command)) {
    throw new InputError('Unknown command. Run lm --help.')
  }
  if (!item && args.length !== Number(command === 'login')) throw new InputError('Run lm --help for usage.')
  if (command === 'mcp-config') {
    const env = fixture ? {LM_AT_FIXTURE: resolve(fixture)} : server.env
    return print({mcpServers: {latentmemory: {...server, env}}})
  }
  const fields = item && parse(item)
  async function run(account: Account) {
    if (command === 'mcp') return Effect.runPromise(serveAgent(spaceAgent(async () => account)))
    if (command === 'export') {
      const records = await Effect.runPromise(personalSpace(account, library).list())
      return print({format: 'latentmemory.space.v1', owner: account.did, ...library, records})
    }
    const {dispatch, open} = space(account)
    if (item) return print(await Effect.runPromise(dispatch(item.action.command, fields)))
    print(await Effect.runPromise(open(command === 'login' || command === 'setup')))
  }
  if (fixture) {
    if (command === 'login' || command === 'logout') throw new InputError('Unset LM_AT_FIXTURE for OAuth.')
    return run(await fixtureAccount(fixture))
  }
  await using auth = oauth()
  if (command === 'logout') {
    await auth.logout()
    return print({signedOut: true})
  }
  if (command === 'mcp') {
    // Start before login, then pin the account so an open agent cannot follow
    // a user switch. Re-read the session on every call, including after logout.
    let did = auth.active()
    // Await the whole stdio lifetime before disposing the OAuth client.
    await Effect.runPromise(serveAgent(spaceAgent(() => {
      did ??= auth.active()
      return auth.restore(did)
    })))
    return
  }
  const session = command === 'login' ? await auth.login(args[0].replace(/^@/, '')) : await auth.restore()
  await run(session)
}

try { await main() }
catch (error) {
  console.error(error instanceof InputError || error instanceof LoginError ? error.message :
    'Could not connect to your personal Space. Check the handle, network and login with lm status.')
  process.exitCode = 1
}
