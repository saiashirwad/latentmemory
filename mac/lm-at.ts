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
    '  lm-at login <handle>  ·  setup  ·  logout  ·  status  ·  export  ·  mcp-config  ·  mcp',
    '  lm-at iphone [--team <id>] [--device <udid>]',
    ...actions.map(({usage}) => '  lm-at ' + usage),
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
  } catch { throw new InputError('Usage: lm-at ' + item.usage) }
}

async function main() {
  const item = actions.find(entry => entry.name === command)
  if (!command || command === '--help' || command === 'help') return help()
  if (item && args.length === 1 && args[0] === '--help') {
    return console.log('lm-at ' + item.usage + '\n' + item.action.tool.description)
  }
  if (command === 'iphone') {
    const usage = 'lm-at iphone [--team <id>] [--device <udid>]'
    if (args.length === 1 && args[0] === '--help') return console.log(usage)
    const options = {team: {type: 'string'}, device: {type: 'string'}} as const
    let settings
    try { settings = parseArgs({args, options}).values } catch { throw new InputError('Usage: ' + usage) }
    await Effect.runPromise(installIPhone(settings).pipe(Effect.mapError(error =>
      error instanceof InputError ? error : error.cause instanceof InputError ? error.cause :
        new InputError('Could not install the Spaces app. Check Xcode signing and device access.'))))
    return print({installed: bundleId})
  }
  if (!item && !['mcp', 'mcp-config', 'setup', 'export', 'status', 'login', 'logout'].includes(command)) {
    throw new InputError('Unknown command. Run lm-at --help.')
  }
  if (!item && args.length !== Number(command === 'login')) throw new InputError('Run lm-at --help for usage.')
  if (command === 'mcp-config') {
    const env = fixture ? {LM_AT_FIXTURE: resolve(fixture)} : {LM_AT_HOME: authHome}
    const server = {command: process.execPath, args: [import.meta.filename, 'mcp'], env}
    return print({mcpServers: {'latentmemory-at': server}})
  }
  const fields = item && parse(item)
  async function run(account: Account, restore = async () => account) {
    if (command === 'mcp') return Effect.runPromise(serveAgent('latentmemory-at', spaceAgent(restore)))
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
  const session = command === 'login' ? await auth.login(args[0].replace(/^@/, '')) : await auth.restore()
  const {did} = session
  await run(session, () => auth.restore(did))
}

try { await main() }
catch (error) {
  console.error(error instanceof InputError || error instanceof LoginError ? error.message :
    'Could not connect to your personal Space. Check the handle, network and login with lm-at status.')
  process.exitCode = 1
}
