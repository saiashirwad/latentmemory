import assert from 'node:assert/strict'
import test from 'node:test'
import {NodeServices} from '@effect/platform-node'
import {Effect} from 'effect'
import {configureExecutor} from './executor.ts'

const server = {command: '/bin/node', args: ['/Applications/Latent Memory/lm.ts', 'mcp'], env: {LM_AT_HOME: '/private/auth'}}
const tools = ['list_notebooks', 'review_attempts']
const config = {transport: 'stdio', ...server}
const ok = (data: unknown) => JSON.stringify({ok: true, data})

function configure(run: (args: string[]) => string) {
  return configureExecutor(server, tools, args => Effect.sync(() => run(args))).pipe(
    Effect.provide(NodeServices.layer), Effect.runPromise,
  )
}

test('one local registration is reused without copying AT credentials or changing approval policies', async () => {
  let registrations = 0
  const run = (args: string[]) => {
    if (args[0] === '--version') return 'executor v1.6.12'
    assert.ok(args.includes('--base-url') && args.includes('http://localhost:4788'))
    if (args[3] === 'getServer') return ok({integration: registrations ? {config} : null})
    if (args[3] === 'addServer') {
      const request = JSON.parse(args[4])
      assert.deepEqual(request.staticEnv, server.env)
      assert.equal(request.command, server.command)
      assert.deepEqual(request.args, server.args)
      assert.equal(request.transport, 'stdio')
      return [
        'Execution paused: Add an MCP server', '', 'Arguments:', args[4], '',
        'Requested schema:', '{"type":"object","properties":{}}', '', 'executionId: exec_1234',
      ].join('\n')
    }
    if (args[0] === 'resume') {
      assert.deepEqual(args, ['resume', '--execution-id', 'exec_1234', '--base-url', 'http://localhost:4788',
        '--action', 'accept', '--content', '{}'])
      registrations++
      return ok({slug: 'latentmemory'})
    }
    assert.equal(args[1], 'search')
    return JSON.stringify({items: tools.map(name => ({path: 'latentmemory.org.default.' + name}))})
  }
  for (const first of [true, false]) {
    const result = await configure(run)
    assert.equal(result.created, first)
    assert.equal(result.tools, 2)
  }
  assert.equal(registrations, 1)
})

test('a different installation, stale tools or changed request never get silently accepted', async () => {
  let approvals = 0
  for (const scenario of ['conflict', 'stale', 'other-request', 'invalid-json', 'extra-field']) {
    const run = (args: string[]) => {
      if (args[0] === '--version') return 'executor v1.6.12'
      if (args[3] === 'getServer') {
        if (scenario !== 'conflict' && scenario !== 'stale') return ok({integration: null})
        return ok({integration: {config: scenario === 'conflict' ? {...config, command: 'other'} : config}})
      }
      if (args[3] === 'addServer') return [
        'Execution paused: Add an MCP server', '', 'Arguments:',
        scenario === 'other-request' ? '{"command":"different"}' : scenario === 'invalid-json' ? '{' :
          JSON.stringify({...JSON.parse(args[4]), extra: true}), '',
        'Requested schema:', '{"type":"object","properties":{}}', '', 'executionId: exec_0000',
      ].join('\n')
      if (args[0] === 'resume') approvals++
      return JSON.stringify({items: tools.map(name => ({path: 'older.' + name}))})
    }
    await assert.rejects(configure(run), /different|Refresh/)
  }
  assert.equal(approvals, 0)
})

test('a malformed status cannot trigger registration or print the response', async () => {
  const calls: string[] = []
  await assert.rejects(configure(args => {
    calls.push(args[3] ?? args[0])
    return args[0] === '--version' ? 'executor v1.6.12' : ok({other: 'private'})
  }), (error: Error) => {
    assert.doesNotMatch(error.message, /private/)
    return true
  })
  assert.deepEqual(calls, ['--version', 'getServer'])
})
