import assert from 'node:assert/strict'
import {execFileSync, spawn, spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import test from 'node:test'
import {Effect} from 'effect'
import {commands} from './agent.ts'
import {oauth} from './at-auth.ts'
import {space, spaceAgent} from './at-space.ts'

const fixture = join(import.meta.dirname, '../tests/at-pds')
test('scoped OAuth to a real local PDS creates only personal records and survives CLI restarts', {
  skip: !existsSync(join(fixture, 'node_modules')) && 'Run npm ci in tests/at-pds for the OAuth integration test.',
  timeout: 30_000,
}, async t => {
  const server = spawn(process.execPath, [join(fixture, 'serve.ts')], {
    env: {...process.env, LM_TEST_PDS_OAUTH: '1', LM_TEST_PDS_PORT: '0'},
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  const home = mkdtempSync(join(tmpdir(), 'lm-oauth-'))
  t.after(async () => {
    if (server.exitCode === null) server.kill('SIGTERM')
    await exited
    rmSync(home, {recursive: true, force: true})
  })
  const {value: path} = await createInterface({input: server.stdout})[Symbol.asyncIterator]().next()
  assert.ok(path)
  const {identifier, did, plcDirectoryUrl, consentURL, service} = JSON.parse(readFileSync(path, 'utf8'))
  const other = await fetch(service + '/xrpc/com.atproto.server.createAccount', {
    method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify({handle: 'walkersecond.test', email: 'other@example.org', password: randomUUID()}),
  })
  assert.equal(other.status, 200)
  const {did: otherDid} = await other.json()
  const resolver = {allowHttp: true, plcDirectoryUrl, handleResolver: {
    resolve: async (handle: string) => handle === 'walkersecond.test' ? otherDid : did,
  }}
  async function approveWalker(url: URL) {
    const result = await fetch(consentURL, {method: 'POST', body: JSON.stringify({url}), redirect: 'error'})
    assert.equal(result.status, 200)
    const {redirect} = await result.json()
    assert.equal(new URL(redirect).origin, 'http://127.0.0.1:48137')
    await fetch(redirect, {redirect: 'error'})
  }
  {
    await using auth = oauth(home, resolver)
    // The same PDS issues both identities. The consent browser always
    // selects walker.test, regardless of the requested login hint.
    await assert.rejects(auth.login('walkersecond.test', approveWalker), /Approve the same account/)
    assert.equal(auth.active(), undefined)
    assert.equal(existsSync(join(home, 'session.json')), false)
    const session = await auth.login(identifier, approveWalker)
    assert.equal(session.did, did)
    assert.equal(statSync(join(home, 'session.json')).mode & 0o777, 0o600)
    const {open, dispatch} = space(session)
    await assert.rejects(Effect.runPromise(open(false)), /No personal Space/)
    await Effect.runPromise(open(true))
    await Effect.runPromise(dispatch('Add', {prompt: 'Private OAuth test?'}))
  }
  {
    await using auth = oauth(home, resolver)
    const session = await auth.restore()
    const noBrowser = () => assert.fail('Existing sign-in should not open a browser')
    assert.equal((await auth.login(identifier, noBrowser)).did, did)
    await assert.rejects(auth.login('walkersecond.test', noBrowser), /changing accounts/)

    // Simulate two agents needing the same rotating refresh token at once.
    // Only the disposable PDS credential is touched.
    const file = join(home, 'session.json')
    const previous = JSON.parse(readFileSync(file, 'utf8'))
    previous.tokenSet.expires_at = new Date(0).toISOString()
    writeFileSync(file, JSON.stringify(previous))
    {
      await using otherClient = oauth(home, resolver)
      const agents = [auth, otherClient].map(client => spaceAgent(() => client.restore(did)))
      const results = await Promise.all(agents.map(agent => Effect.runPromise(agent('Notebooks', {}))))
      for (const rows of results) assert.equal((rows as unknown[]).length, 1)
    }
    const renewed = JSON.parse(readFileSync(file, 'utf8'))
    assert.ok(renewed.tokenSet.refresh_token !== previous.tokenSet.refresh_token, 'Expected a rotated grant')
    assert.ok(Date.parse(renewed.tokenSet.expires_at) > Date.now())
    assert.equal(statSync(file).mode & 0o777, 0o600)
    await using restarted = oauth(home, resolver)
    assert.equal((await restarted.restore()).did, did)
    const dispatch = spaceAgent(() => auth.restore(session.did))
    const cards = await Effect.runPromise(dispatch('Find', {})) as object[]
    assert.equal(cards.length, 1)
    const query = new URLSearchParams({repo: did, collection: 'app.latentmemory.entry'})
    const publicFeed = await fetch(service + '/xrpc/com.atproto.repo.listRecords?' + query)
    assert.deepEqual((await publicFeed.json()).records, [])
    // Cross-process checks prove that a long-lived agent and the CLI both
    // query the PDS directly.
    const cli = (args: string[], input = '') => execFileSync(process.execPath,
      [join(import.meta.dirname, 'lm.ts'), ...args],
      {env: {...process.env, LM_AT_FIXTURE: path}, input, encoding: 'utf8'})
    const messages = [
      {id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'test', version: '1'}}},
      {method: 'notifications/initialized'},
      {id: 2, method: 'tools/list'},
      {id: 3, method: 'tools/call', params: {name: 'add_card', arguments: {prompt: 'MCP test?'}}},
    ]
    const output = cli(['mcp'], messages.map(m => JSON.stringify({jsonrpc: '2.0', ...m}) + '\n').join(''))
    const replies = output.trim().split('\n').map(line => JSON.parse(line)).sort((a, b) => a.id - b.id)
    assert.equal(replies[0].result.serverInfo.name, 'latentmemory')
    assert.match(replies[0].result.instructions, /personal AT server can read all text/)
    assert.equal(replies[1].result.tools.length, 9)
    for (const tool of replies[1].result.tools) {
      assert.equal(tool.annotations.openWorldHint, true)
      assert.match(tool.description, /^Personal AT Space/)
    }
    assert.equal(replies[2].result.structuredContent.prompt, 'MCP test?')
    assert.equal(JSON.parse(cli(['find', '--query', 'MCP']))[0].id, replies[2].result.structuredContent.id)
    const copy = JSON.parse(cli(['export']))
    assert.equal(copy.owner, did)
    assert.equal(copy.records.length, 2)
    assert.deepEqual(Object.keys(copy).sort(), ['collection', 'format', 'owner', 'records', 'skey', 'spaceType'])
    assert.equal((await Effect.runPromise(dispatch('Find', {})) as object[]).length, 2)
    await auth.logout()
    assert.equal(auth.active(), undefined)
    await assert.rejects(Effect.runPromise(dispatch('Find', {})), /Sign in first/)
    await using another = oauth(home, resolver)
    await another.login(identifier, approveWalker)
    await assert.rejects(auth.restore(otherDid), /account changed/)
    assert.equal((await Effect.runPromise(dispatch('Find', {})) as object[]).length, 2)
    await another.logout()
  }
})

const did = 'did:plc:aaaaaaaaaaaaaaaaaaaaaaaa'
const uri = 'at:space/' + did + '/app.latentmemory.library/personal'
const collection = 'app.latentmemory.entry'
const policy = 'com.atproto.personalspace.policy'
const createdAt = '2026-12-25T08:00:00.000Z'

test('MCP schemas enforce closed arguments and the same page limits as CLI dispatch', async () => {
  for (const {tool} of commands) assert.equal(tool.inputSchema.additionalProperties, false)
  const records = Array.from({length: 52}, (_, i) => ({
    collection, rkey: 'cards-' + i,
    value: {$type: collection, kind: 'cards', id: String(i), createdAt, notebook: 'Rust', prompt: String(i), context: ''},
  }))
  const {dispatch} = space({
    did, async fetchHandler(path) {
      if (path.includes('getSpace')) return Response.json({space: uri, policy: {$type: policy}})
      assert.ok(path.includes('listRecords'))
      return Response.json({records})
    },
  })
  const run = (command: string, args: object) => Effect.runPromise(dispatch(command, args))
  assert.equal((await run('Notebooks', {}) as object[]).length, 1)
  await assert.rejects(run('Notebooks', {unused: 'secret'}), {message: 'Invalid arguments for list_notebooks. Expected no fields'})
  await assert.rejects(run('Add', {prompt: 'secret', unused: true}), (error: Error) => {
    assert.match(error.message, /Invalid arguments for add_card/)
    assert.doesNotMatch(error.message, /secret/)
    return true
  })
  assert.equal((await run('Find', {}) as object[]).length, 50)
  assert.equal((await run('Find', {offset: 50}) as object[]).length, 2)
  assert.equal((await run('Find', {limit: 1}) as object[]).length, 1)
  for (const args of [{limit: 0}, {limit: 201}, {limit: null}, {offset: -1}, {offset: 1.1}, {offset: 2 ** 53}]) {
    await assert.rejects(run('Find', args), /Invalid arguments/)
  }
})

test('only the personal policy can open, and policy changes abort publication', async () => {
  let reads = 0
  const calls: string[] = []
  const {dispatch} = space({
    did, async fetchHandler(path) {
      const method = path.split('?')[0].split('.').at(-1)!
      calls.push(method)
      if (method === 'getSpace') return Response.json({space: uri, policy: {
        $type: ++reads === 1 ? policy : 'com.atproto.memberspace.policy',
      }})
      return Response.json({records: []})
    },
  })
  await assert.rejects(Effect.runPromise(dispatch('Add', {prompt: 'Personal?'})), /personal Space/)
  await assert.rejects(Effect.runPromise(dispatch('Find', {})), /personal Space/)
  assert.deepEqual(calls, ['getSpace', 'listRecords', 'getSpace', 'getSpace'])
})

test('a collision rereads the winner once, and unrelated failures never retry', async () => {
  for (const [scenario, expected, reads, creates] of [
    ['persistent', /Conflicting/, 2, 2],
    ['different', /different context/, 2, 1],
    ['read-error', /Conflicting/, 1, 0],
    ['write-error', /503/, 1, 1],
  ] as const) {
    let lists = 0
    let writes = 0
    const records: object[] = []
    const conflict = () => Response.json({error: 'RecordAlreadyExists'}, {status: 400})
    const {dispatch} = space({
      did, async fetchHandler(path, init) {
        if (path.includes('getSpace')) return Response.json({space: uri, policy: {$type: policy}})
        if (path.includes('listRecords')) {
          lists++
          return scenario === 'read-error' ? conflict() : Response.json({records})
        }
        assert.ok(path.endsWith('createRecord'))
        writes++
        if (scenario === 'write-error') return Response.json({error: 'Unavailable'}, {status: 503})
        if (scenario === 'different') {
          const {rkey, record} = JSON.parse(String(init?.body))
          records.push({collection, rkey, value: {...record, context: 'Saved by someone else'}})
        }
        return conflict()
      },
    })
    await assert.rejects(Effect.runPromise(dispatch('Add', {prompt: 'Same question?'})), expected)
    assert.equal(lists, reads, scenario)
    assert.equal(writes, creates, scenario)
  }
})

test('unordered pages preserve a mixed walk, thread receipts, assessments and retry identity', async () => {
  const records = new Map<string, object>()
  function save(kind: string, id: string, attrs: object) {
    records.set(kind + '-' + id, {$type: collection, kind, id, ...attrs})
  }
  save('cards', 'recall', {createdAt, prompt: 'Why?', notebook: 'Rust', context: 'Evaluation notes'})
  for (const id of ['q1', 'q2']) save('questions', id, {
    createdAt, prompt: id, notebook: 'Rust', quote: 'Example', reason: 'Scope', threadId: 'thread', brief: '',
  })
  const answers = [
    {id: 'r1', createdAt, cardId: 'recall', sessionId: 's', transcript: 'Answer\n'.repeat(20_000)},
    {id: 'r2', createdAt, cardId: 'q1', sessionId: 's', transcript: 'A suggestion'},
  ]
  save('walks', 's', {attempts: answers})
  const {dispatch} = space({
    did, async fetchHandler(path, init) {
      const url = new URL(path, 'http://127.0.0.1')
      switch (url.pathname) {
        case '/xrpc/com.atproto.space.getSpace': return Response.json({space: uri, policy: {$type: policy}})
        case '/xrpc/com.atproto.space.listRecords': {
          const rows = Array.from(records).reverse().map(([rkey, value]) => ({rkey, value, collection}))
          const offset = Number(url.searchParams.get('cursor') ?? 0)
          return Response.json({records: rows.slice(offset, offset + 1),
            cursor: rows.length > offset + 1 ? String(offset + 1) : undefined})
        }
        case '/xrpc/com.atproto.space.createRecord': {
          const body = JSON.parse(String(init?.body))
          assert.equal(body.repo, did)
          assert.equal(body.space, uri)
          assert.equal(body.collection, collection)
          if (records.has(body.rkey)) return Response.json({error: 'RecordAlreadyExists'}, {status: 400})
          records.set(body.rkey, body.record)
          return Response.json({cid: 'ack', uri: [uri, did, collection, body.rkey].join('/')})
        }
        default: throw new Error('Unexpected request')
      }
    },
  })
  const run = (cmd: string, args: object) => Effect.runPromise(dispatch(cmd, args))
  const recall = await run('Review', {}) as {id: string, transcript: string}[]
  assert.equal(recall.length, 1)
  assert.equal(recall[0].transcript, answers[0].transcript)
  const thread = {threadId: 'thread', pending: true}
  assert.deepEqual((await run('Review', thread) as {id: string}[]).map(item => item.id), ['r2'])
  await assert.rejects(run('MarkRead', {threadId: 'other', attemptId: 'r2'}), /Unknown reply/)
  await run('MarkRead', {threadId: 'thread', attemptId: 'r2'})
  await run('Resolve', {threadId: 'thread', cardId: 'q2', attemptId: 'r2'})
  await run('Assess', {attemptId: 'r1', feedback: 'Discuss this.'})
  assert.deepEqual(await run('Review', {pending: true}), [])
  assert.deepEqual(await run('Review', thread), [])
  const prompts = await run('Find', {threadId: 'thread'}) as {resolved: boolean}[]
  assert.ok(prompts.every(item => item.resolved))
  const hint = 'What happens **first**?'
  const answer = 'One write.\n\n```mermaid\nflowchart LR\n A --> B\n```'
  const add = () => run('Add', {prompt: 'One question', hint, answer})
  const [first, second] = await Promise.all([add(), add()])
  assert.deepEqual(first, second)
  assert.deepEqual(await run('Find', {query: 'flowchart'}), [first])
  assert.deepEqual(await run('Find', {query: 'first**'}), [first])
  await assert.rejects(run('Add', {prompt: 'One question', hint, answer: 'Changed'}), /different/)
  await assert.rejects(run('Add', {prompt: 'One question', hint: '   '}), /Invalid arguments/)
  const ask = {threadId: 'next', prompt: 'Decide?', quote: 'Maybe.', reason: 'Planning.', hint}
  await run('Ask', ask)
  await assert.rejects(run('Ask', {...ask, answer}), /different/)
  const [deferred] = await run('Find', {threadId: 'next'}) as Record<string, unknown>[]
  assert.equal(deferred.hint, hint)
  assert.ok(!('answer' in deferred))
  assert.equal(records.size, 9)
  save('walks', 's', {attempts: [...answers, {...answers[1], id: 'r3', cardId: 'missing'}]})
  await assert.rejects(run('Review', {}), /Incomplete/)
  await assert.rejects(add(), /Incomplete/)
  assert.equal(records.size, 9)
})

test('CLI help and invalid flags leave the account alone and keep errors off stdout', t => {
  const home = mkdtempSync(join(tmpdir(), 'lm-help-'))
  t.after(() => rmSync(home, {recursive: true, force: true}))
  const run = (...args: string[]) => spawnSync(process.execPath, [join(import.meta.dirname, 'lm.ts'), ...args], {
    env: {...process.env, LM_AT_FIXTURE: '', LM_AT_HOME: home}, encoding: 'utf8',
  })
  const help = run('mark-read', '--help')
  assert.equal(help.status, 0)
  assert.match(help.stdout, /lm mark-read --thread-id <string> --attempt-id <string>/)
  assert.equal(help.stderr, '')
  for (const args of [['find', '--limit', '1e2'], ['review', '--pending=false'], ['add', '--context', 'private']]) {
    const result = run(...args)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.match(result.stderr, /^Usage: lm /)
    assert.doesNotMatch(result.stderr, /private|Error|\n +at /)
  }
  const status = run('status')
  assert.equal(status.status, 1)
  assert.equal(status.stdout, '')
  assert.match(status.stderr, /^Sign in first/)
  assert.deepEqual(readdirSync(home), [])
})

test('stdio starts before login, lists study fields and reports missing consent without creating a library', t => {
  const home = mkdtempSync(join(tmpdir(), 'lm-signed-out-'))
  t.after(() => rmSync(home, {recursive: true, force: true}))
  const messages = [
    {id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'test', version: '1'}}},
    {method: 'notifications/initialized'},
    {id: 2, method: 'tools/list'},
    {id: 3, method: 'tools/call', params: {name: 'list_notebooks', arguments: {}}},
  ]
  const output = execFileSync(process.execPath, [join(import.meta.dirname, 'lm.ts'), 'mcp'], {
    env: {...process.env, LM_AT_FIXTURE: '', LM_AT_HOME: home},
    input: messages.map(m => JSON.stringify({jsonrpc: '2.0', ...m}) + '\n').join(''), encoding: 'utf8',
  })
  const results = output.trim().split('\n').map(line => JSON.parse(line)).sort((a, b) => a.id - b.id)
  for (const name of ['add_card', 'ask_on_walk']) {
    const tool = results[1].result.tools.find((tool: {name: string}) => tool.name === name)
    assert.equal(tool.inputSchema.properties.hint.type, 'string')
    assert.equal(tool.inputSchema.properties.answer.type, 'string')
  }
  assert.ok(results[2].result.isError)
  assert.match(results[2].result.content[0].text, /lm login/)
  assert.deepEqual(readdirSync(home), [])
})
