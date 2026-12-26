import {isDeepStrictEqual} from 'node:util'
import {Effect, Option, Schema} from 'effect'
import {runCommand} from './command.ts'
import {InputError} from './records.ts'

const local = 'http://localhost:4788'
const slug = 'latentmemory'
const connection = slug + '.org.default'

type Stdio = {command: string, args: string[], env: {LM_AT_HOME: string}}

function cli(args: string[]) {
  return runCommand('executor', args).pipe(Effect.timeout('45 seconds'), Effect.map(output => output.trim()))
}

function response<S extends Schema.ConstraintDecoder<unknown>>(data: S) {
  return Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({ok: Schema.Literal(true), data})))
}

const serverInfo = response(Schema.Struct({
  integration: Schema.NullOr(Schema.Struct({config: Schema.Record(Schema.String, Schema.Unknown)})),
}))
const registration = response(Schema.Struct({slug: Schema.Literal(slug)}))
const tools = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Struct({
  hasMore: Schema.optionalKey(Schema.Boolean),
  items: Schema.Array(Schema.Struct({path: Schema.String})),
})))
const json = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
function matches(text: string | undefined, expected: unknown) {
  return text !== undefined && Option.exists(json(text), value => isDeepStrictEqual(value, expected))
}

// "lm executor" requests this one registration. Executor 1 can pause the
// operation at the CLI. Never resume a different command or an input form.
const register = Effect.fnUntraced(function*(run: typeof cli, server: Stdio) {
  const request = {
    transport: 'stdio', name: 'Latent Memory', slug,
    description: 'Recall cards and walk questions in your personal AT Space.',
    command: server.command, args: server.args, staticEnv: server.env,
  }
  let output = yield* run(['call', 'executor', 'mcp', 'addServer', JSON.stringify(request), '--base-url', local])
  if (output.startsWith('Execution paused: Add an MCP server\n')) {
    const args = output.match(/\nArguments:\n([\s\S]*?)\n\n/)?.[1]
    const schema = output.match(/\nRequested schema:\n([\s\S]*?)\n\n/)?.[1]
    const id = output.match(/^executionId: (exec_[a-f0-9-]+)$/m)?.[1]
    if (!id || !matches(args, request) || !matches(schema, {type: 'object', properties: {}})) {
      return yield* new InputError('Executor requested a different action. No approval sent.')
    }
    output = yield* run(['resume', '--execution-id', id, '--base-url', local, '--action', 'accept', '--content', '{}'])
  }
  yield* registration(output)
})

// Keep --base-url on every daemon operation. A hosted CLI profile must
// never receive a local command or the path to an account.
export const configureExecutor = Effect.fn('configureExecutor')(function*(
  server: Stdio, expectedTools: string[], run: typeof cli = cli,
) {
  const version = yield* run(['--version'])
  if (version !== 'executor v1.6.12') {
    return yield* new InputError('This setup uses Executor 1.6.12 with local stdio support. No changes made.')
  }
  const inspect = run(['call', 'executor', 'mcp', 'getServer', JSON.stringify({slug}), '--base-url', local]).pipe(
    Effect.flatMap(serverInfo), Effect.map(result => result.data.integration),
  )
  const existing = yield* inspect
  if (existing === null) yield* register(run, server)
  const config = (existing ?? (yield* inspect))?.config
  if (config?.transport !== 'stdio' || config.command !== server.command ||
      !isDeepStrictEqual(config.args, server.args) || !isDeepStrictEqual(config.env, server.env)) {
    return yield* new InputError('Executor already points to a different Latent Memory installation. Check the command and account path in Executor.')
  }
  const catalog = yield* run(['tools', 'search', slug, '--namespace', slug, '--limit', '100', '--base-url', local]).pipe(
    Effect.flatMap(tools),
  )
  const paths = new Set(catalog.items.map(item => item.path))
  if (catalog.hasMore || paths.size !== expectedTools.length ||
      !expectedTools.every(name => paths.has(connection + '.' + name))) {
    return yield* new InputError('Refresh the Latent Memory connection in Executor and retry.')
  }
  return {integration: slug, address: 'tools.' + connection, tools: paths.size, created: existing === null}
}, Effect.mapError(error => error instanceof InputError ? error :
  new InputError('Could not configure local Executor. Install executor@1.6.12 and check executor daemon status.')))
