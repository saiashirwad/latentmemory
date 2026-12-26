import assert from 'node:assert/strict'
import test from 'node:test'
import {Effect} from 'effect'
import {configureExecutor} from './executor.ts'

const server = {command: '/bin/node', args: ['/Applications/Latent Memory/lm.ts', 'mcp'], env: {LM_AT_HOME: '/private/auth'}}
const tools = ['list_notebooks', 'review_attempts']
const config = {transport: 'stdio', ...server}
const ok = (data: unknown) => JSON.stringify({ok: true, data})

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
    const result = await Effect.runPromise(configureExecutor(server, tools, run))
    assert.equal(result.created, first)
    assert.equal(result.tools, 2)
  }
  assert.equal(registrations, 1)
})

test('a different installation, stale tools or changed request never get silently accepted', async () => {
  let approvals = 0
  for (const scenario of ['conflict', 'stale', 'other-request']) {
    const run = (args: string[]) => {
      if (args[0] === '--version') return 'executor v1.6.12'
      if (args[3] === 'getServer') {
        if (scenario === 'other-request') return ok({integration: null})
        return ok({integration: {config: scenario === 'conflict' ? {...config, command: 'other'} : config}})
      }
      if (args[3] === 'addServer') return [
        'Execution paused: Add an MCP server', '', 'Arguments:', '{"command":"different"}', '',
        'Requested schema:', '{"type":"object","properties":{}}', '', 'executionId: exec_0000',
      ].join('\n')
      if (args[0] === 'resume') approvals++
      return JSON.stringify({items: tools.map(name => ({path: 'older.' + name}))})
    }
    await assert.rejects(Effect.runPromise(configureExecutor(server, tools, run)), /different|Refresh/)
  }
  assert.equal(approvals, 0)
})
