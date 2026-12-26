import {execFileSync} from 'node:child_process'
import {isDeepStrictEqual} from 'node:util'
import {Effect} from 'effect'
import {InputError} from './records.ts'

const local = 'http://localhost:4788'
const slug = 'latentmemory'
const connection = slug + '.org.default'

type Stdio = {command: string, args: string[], env: {LM_AT_HOME: string}}
type Run = (args: string[]) => string

function cli(args: string[]) {
  // A hosted CLI profile must never receive a local command or session path.
  return execFileSync('executor', args, {
    encoding: 'utf8', timeout: 45_000, stdio: ['ignore', 'pipe', 'pipe'],
  }).trim()
}

function data(output: string) {
  if (!output.startsWith('{')) throw new InputError('Executor needs attention. Open Executor locally and check the integration.')
  const result = JSON.parse(output)
  if (result.ok !== true) throw new InputError('Executor could not complete the setup. Check the local daemon.')
  return result.data
}

// "lm executor" requests this one registration. Executor 1 can pause the
// operation at the CLI. Never resume a different command or an input form.
function register(run: Run, server: Stdio) {
  const request = {
    transport: 'stdio', name: 'Latent Memory', slug,
    description: 'Recall cards and walk questions in your personal AT Space.',
    command: server.command, args: server.args, staticEnv: server.env,
  }
  let output = run(['call', 'executor', 'mcp', 'addServer', JSON.stringify(request), '--base-url', local])
  if (output.startsWith('Execution paused: Add an MCP server\n')) {
    const args = output.match(/\nArguments:\n([\s\S]*?)\n\n/)?.[1]
    const schema = output.match(/\nRequested schema:\n([\s\S]*?)\n\n/)?.[1]
    const id = output.match(/^executionId: (exec_[a-f0-9-]+)$/m)?.[1]
    if (!args || !schema || !id || !isDeepStrictEqual(JSON.parse(args), request) ||
        !isDeepStrictEqual(JSON.parse(schema), {type: 'object', properties: {}})) {
      throw new InputError('Executor requested a different action. No approval sent.')
    }
    output = run(['resume', '--execution-id', id, '--base-url', local, '--action', 'accept', '--content', '{}'])
  }
  if (data(output).slug !== slug) throw new InputError('Unexpected integration name. Check Executor.')
}

export function configureExecutor(server: Stdio, expectedTools: string[], run: Run = cli) {
  return Effect.try({
    try() {
      if (run(['--version']) !== 'executor v1.6.12') {
        throw new InputError('This setup uses Executor 1.6.12 with local stdio support. No changes made.')
      }
      const inspect = () => data(run(['call', 'executor', 'mcp', 'getServer', JSON.stringify({slug}), '--base-url', local])).integration
      const existing = inspect()
      if (existing === null) register(run, server)
      const config = (existing ?? inspect())?.config
      if (config?.transport !== 'stdio' || config.command !== server.command ||
          !isDeepStrictEqual(config.args, server.args) || !isDeepStrictEqual(config.env, server.env)) {
        throw new InputError('Executor already points to a different Latent Memory installation. Check the command and account path in Executor.')
      }
      const catalog = JSON.parse(run(['tools', 'search', slug, '--namespace', slug, '--limit', '100', '--base-url', local]))
      const paths = new Set(catalog.items.map((item: {path: string}) => item.path))
      if (catalog.hasMore || paths.size !== expectedTools.length ||
          !expectedTools.every(name => paths.has(connection + '.' + name))) {
        throw new InputError('Refresh the Latent Memory connection in Executor and retry.')
      }
      return {integration: slug, address: 'tools.' + connection, tools: paths.size, created: existing === null}
    },
    catch: error => error instanceof InputError ? error :
      new InputError('Could not configure local Executor. Install executor@1.6.12 and check executor daemon status.'),
  })
}
