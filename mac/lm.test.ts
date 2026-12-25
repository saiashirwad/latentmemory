import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import type {AddressInfo} from 'node:net'
import type {IncomingMessage} from 'node:http'
import test, {type TestContext} from 'node:test'
import {simulatorSpeech} from './simulator.ts'
import {agentPlist} from './launchd.ts'
import {openStore} from './store.ts'
import {activeIP, pairingToken, syncServer} from './sync.ts'

function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'latentmemory-'))
  const path = join(home, 'memory.sqlite')
  const store = openStore(path)
  t.after(() => {
    store.close()
    rmSync(home, {recursive: true, force: true})
  })
  const cli = (args: string[], input?: string) => execFileSync(join(import.meta.dirname, '../lm'), args, {
    env: {...process.env, LM_HOME: home}, input, encoding: 'utf8',
  })
  function mcp(...requests: object[]) {
    const messages = [
      {method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name:'test',version:'1'}}},
      {method: 'notifications/initialized', id: undefined}, ...requests,
    ]
    const input = messages.map((m, id) => JSON.stringify({jsonrpc: '2.0', id, ...m})).join('\n') + '\n'
    const [init, ...responses] = cli(['mcp'], input).trim().split('\n').map(line => JSON.parse(line))
    assert.equal(init.result.protocolVersion, '2025-06-18')
    assert.match(init.result.instructions, /approval/)
    assert.equal(responses.length, requests.length)
    return responses.sort((a, b) => a.id - b.id).map(r => r.result)
  }
  return {home, store, cli, mcp}
}

const call = (name: string, args?: object) => ({method: 'tools/call', params: {name, arguments: args}})

const answer = {
  id: 'one', sessionId: 'walk', createdAt: '2026-10-31T02:30:45Z',
  transcript: ' I thought…\nActually, maybe not.  ',
}

test('phone auth, notebook selection, exact retry and conflict preservation', async t => {
  const {home, store, cli} = setup(t)
  const token = pairingToken(home)
  assert.equal(pairingToken(home), token)
  assert.equal(statSync(join(home, 'token')).mode & 0o777, 0o600)

  const server = syncServer(store, token).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1/'
  const request = (path: string, body?: unknown, key = token) => fetch(base + path, {
    method: body ? 'POST' : 'GET', body: JSON.stringify(body),
    headers: {authorization: 'Bearer ' + key, 'content-type': 'application/json'},
  })

  assert.equal((await request('simulator/speech', {})).status, 404)
  const notebook = 'C++ & Rust / 类型'
  const card = JSON.parse(cli(['add', '--notebook', notebook, '--prompt', 'Moves?', '--context', 'Example']))
  store.add({prompt: 'Another question'})
  assert.equal((await request('notebooks', undefined, 'wrong')).status, 401)
  assert.deepEqual(await (await request('notebooks')).json(), {
    notebooks: [{name: notebook, count: 1}, {name: 'Inbox', count: 1}],
  })
  assert.equal((await request('cards')).status, 400)
  assert.deepEqual(await (await request('cards?notebook=' + encodeURIComponent(notebook))).json(), {cards: [{...card, context: ''}]})

  const attempt = {...answer, cardId: card.id}
  assert.equal((await request('attempts', attempt, '')).status, 401)
  assert.equal((await request('attempts', {...attempt, cardId: 'missing'})).status, 404)
  assert.equal((await request('attempts', {...attempt, audio: 'unexpected'})).status, 400)
  assert.equal((await request('attempts', {...attempt, createdAt: 'yesterday'})).status, 400)
  assert.equal((await request('attempts', {...attempt, transcript: ' '})).status, 400)
  assert.equal((await request('attempts', {...attempt, transcript: 'a'.repeat(4 * 1024 * 1024)})).status, 413)
  for (const response of await Promise.all([request('attempts', attempt), request('attempts', attempt)])) {
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {id: attempt.id})
  }
  assert.equal((await request('attempts', {...attempt, transcript: 'edited'})).status, 409)
  assert.equal((await request('attempts', {...attempt, sessionId: 'edited'})).status, 409)
  const review = JSON.parse(cli(['review']))
  assert.equal(review.length, 1)
  assert.equal(review[0].transcript, answer.transcript)
  assert.equal(review[0].context, 'Example')
})

test('late sync, cross-session history, feedback and duplicate prompts', t => {
  const {store, cli} = setup(t)
  const card = {prompt: 'Describe Pin', notebook: 'Rust', context: 'Why does it matter?'}
  const {id: cardId} = store.add(card)
  assert.equal(store.add(card).id, cardId)
  assert.throws(() => store.add({...card, context: 'edited'}))
  assert.equal(store.find({query: 'PIN'}).length, 1)
  store.accept({...answer, cardId})
  store.accept({...answer, cardId, id: 'earlier', sessionId: 'yesterday', createdAt: '2026-10-31T04:30:45+05:30'})
  assert.deepEqual(store.sessions().map(s => s.sessionId), ['walk', 'yesterday'])
  assert.deepEqual(store.review().map(a => a.id), ['one'])
  assert.deepEqual(store.review({sessionId: 'yesterday'}).map(a => a.id), ['earlier'])
  cli(['assess', '--attempt-id', 'one', '--feedback', 'First note'])
  cli(['assess', '--attempt-id', 'one', '--feedback', 'Second note'])
  assert.equal(store.sessions()[0].pending, 0)
  assert.deepEqual(JSON.parse(cli(['review', '--pending'])).map((a: {id: string}) => a.id), ['earlier'])
  const history = JSON.parse(cli(['review', '--card-id', cardId]))
  assert.equal(history.length, 2)
  assert.deepEqual(history[1].assessments.map((a: {feedback: string}) => a.feedback), ['First note', 'Second note'])
  assert.equal(history[1].transcript, answer.transcript)
})

test('stdio MCP handshake and capture-to-feedback workflow against the same SQLite store', t => {
  const {store, mcp} = setup(t)
  const [list, created, invalid] = mcp(
    {method: 'tools/list'}, call('add_card', {prompt: 'What is Pin?'}), call('add_card', {prompt: 42}),
  )
  for (const tool of list.tools) assert.equal(tool.annotations.openWorldHint, false)
  assert.deepEqual(list.tools.map((tool: {name: string}) => tool.name).sort(), [
    'add_card', 'ask_on_walk', 'assess_attempt', 'find_cards', 'list_notebooks', 'list_sessions',
    'mark_reply_read', 'resolve_question', 'review_attempts',
  ])
  assert.equal(invalid.isError, true)
  const card = JSON.parse(created.content[0].text)
  store.accept({...answer, cardId: card.id})
  const [found, sessions, review, saved] = mcp(
    call('find_cards', {query: 'Pin'}), call('list_sessions'), call('review_attempts', {pending: true}),
    call('assess_attempt', {attemptId: answer.id, feedback: 'One gap'}),
  )
  assert.equal(JSON.parse(found.content[0].text)[0].id, card.id)
  assert.equal(JSON.parse(sessions.content[0].text)[0].pending, 1)
  assert.equal(JSON.parse(review.content[0].text)[0].transcript, answer.transcript)
  assert.equal(JSON.parse(saved.content[0].text).feedback, 'One gap')
  assert.equal(store.review({pending: true}).length, 0)
})

test('Tailscale accepts only the assigned private address of a running client', () => {
  const status = {BackendState: 'Running', TailscaleIPs: ['100.95.1.1', 'fd7a::1']}
  const interfaces = {utun: [{address: '100.95.1.1'}]}
  assert.equal(activeIP(status, interfaces), '100.95.1.1')
  assert.equal(activeIP({...status, BackendState: 'Stopped'}, interfaces), undefined)
  assert.equal(activeIP(status, {}), undefined)
  for (const address of ['0.0.0.0', '192.168.1.1', '100.63.1.1', '100.128.1.1']) {
    assert.equal(activeIP({...status, TailscaleIPs: [address]}, {en0: [{address}]}), undefined)
  }
})

test('launchd paths with spaces, custom port and optional Tailscale', {skip: process.platform !== 'darwin'}, () => {
  for (const tailscale of [true, false]) {
    const home = '/tmp/Latent & Memory'
    const input = agentPlist({home, port: 18181, tailscale})
    const config = JSON.parse(execFileSync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', '-'], {input, encoding: 'utf8'}))
    assert.equal(config.EnvironmentVariables.LM_HOME, home)
    assert.equal(config.EnvironmentVariables.LM_PORT, '18181')
    assert.equal(JSON.parse(config.ProgramArguments[2]).Serve.tailscale, tailscale)
    assert.equal(config.KeepAlive, true)
  }
})

test('simulator speech accepts only authenticated loopback audio', async t => {
  const {store} = setup(t)
  for (const [localAddress, remoteAddress] of [['100.70.0.5', '127.0.0.1'], ['127.0.0.1', '100.70.0.2']]) {
    await assert.rejects(simulatorSpeech({socket: {localAddress, remoteAddress}} as IncomingMessage), {status: 404})
  }
  const server = syncServer(store, 'private', simulatorSpeech).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1/simulator/speech'
  assert.equal((await fetch(url, {method: 'POST'})).status, 401)
  assert.equal((await fetch(url, {method: 'POST', headers: {authorization: 'Bearer private'}})).status, 415)
})

test('invites expire, cannot fetch a notebook or be replayed, and devices revoke independently', async t => {
  const {store} = setup(t)
  const server = syncServer(store, 'local').listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const request = (key: string, pair = false) => fetch(url + (pair ? '/v1/pair' : '/v1/notebooks'), {
    method: pair ? 'POST' : 'GET', headers: {authorization: 'Bearer ' + key},
  })
  const code = (when?: number) => new URL(store.pairing.invite(url, when).link).searchParams.get('code')!
  assert.equal((await request(code(Date.now() - 300001), true)).status, 401)
  const fresh = code()
  assert.equal((await request(fresh)).status, 401)
  const response = await request(fresh, true)
  assert.equal(response.status, 200)
  const {token} = await response.json() as {token: string}
  assert.equal((await request(fresh, true)).status, 401)
  assert.equal((await request(token)).status, 200)
  const second = store.pairing.redeem(code())!
  assert.equal(store.pairing.revoke(store.pairing.list().find(device => device.lastSeen)!.id as string), true)
  assert.equal((await request(token)).status, 401)
  assert.equal((await request(second)).status, 200)
})

test('git library survives a clone without runtime files, auth or unrelated staged files', t => {
  const {home, store, cli} = setup(t)
  const folder = join(home, 'My Library')
  const git = (...args: string[]) => execFileSync('git', ['-C', folder, ...args], {encoding: 'utf8'}).trim()
  const token = pairingToken(home)
  const card = store.add({prompt: 'What changed?', context: 'Compare both.'})
  cli(['setup', '--local-only', '--folder', folder, '--git'])
  cli(['setup', '--local-only', '--folder', folder, '--git'])
  const attempt = {...answer, id: '../../private', cardId: card.id}
  store.accept(attempt)
  store.accept(attempt)
  const note = {attemptId: attempt.id, feedback: 'Notice the counterexample.'}
  assert.equal(store.assess(note).id, store.assess(note).id)
  const localOnly = join(folder, 'notes')
  writeFileSync(localOnly, token)
  git('add', 'notes')
  const version = store.library.snapshot()
  assert.equal(git('rev-parse', 'HEAD'), version.commit)
  assert.equal(store.library.snapshot().commit, version.commit)
  assert.equal(git('diff', '--cached', '--name-only'), 'notes')
  assert.equal(git('remote'), '')
  const paths = git('ls-tree', '-r', '--name-only', 'HEAD').split('\n')
  assert.equal(paths.length, 5)
  for (const path of paths) assert.ok(!git('show', 'HEAD:' + path).includes(token))
  const clone = join(home, 'Restored')
  git('clone', '-q', '--no-local', folder, clone)
  const restored = openStore(join(home, 'fresh.sqlite'))
  t.after(() => restored.close())
  restored.library.setup(clone, false)
  assert.deepEqual(restored.review(), store.review())
  assert.equal(restored.pairing.list().length, 0)
  assert.equal(restored.review()[0].transcript, answer.transcript)
})

test('a missing archive blocks acknowledgement and retry repairs the file without duplicating the answer', t => {
  const {store, home} = setup(t)
  const folder = join(home, 'Records')
  store.library.setup(folder, false)
  const {id: cardId} = store.add({prompt: 'Recall this.'})
  const dir = join(folder, 'attempts')
  renameSync(dir, dir + '.old')
  assert.equal(store.library.health(), 'unavailable')
  assert.throws(() => store.accept({...answer, cardId}))
  renameSync(dir + '.old', dir)
  assert.equal(store.library.health(), 'incomplete')
  assert.deepEqual(store.accept({...answer, cardId}), {id: answer.id})
  assert.equal(store.library.health(), 'available')
  const [file] = readdirSync(dir)
  assert.equal(store.review().length, 1)
  const path = join(dir, file)
  writeFileSync(path, 'modified')
  assert.throws(() => store.accept({...answer, cardId}))
  assert.equal(readFileSync(path,'utf8'), 'modified')
})

test('setup refuses unrelated folders and symlinks', t => {
  const {store, home} = setup(t)
  const folder = join(home, 'Data')
  assert.throws(() => store.library.setup(home, true))
  store.library.setup(folder, false)
  rmSync(join(folder, 'cards'), {recursive: true})
  symlinkSync(home, join(folder, 'cards'))
  assert.throws(() => store.add({prompt: 'Do not write through the link.'}))
  assert.equal(readdirSync(home).filter(f => f.endsWith('.json')).length, 0)
})

const deferred = {
  threadId: 'build-recorder', notebook: 'Mobile', prompt: 'When can I use your answers?',
  quote: 'Leave decisions for my walk.', reason: 'Should I wait for the whole walk?',
}

test('two threads can ask the same thing in one notebook and see only their own answers', async t => {
  const {store} = setup(t)
  const original = store.add({notebook: deferred.notebook, prompt: deferred.prompt, context: 'Mac only'})
  const a = store.ask(deferred)
  const b = store.ask({...deferred, threadId: 'checkout'})
  const open = store.ask({...deferred, prompt: 'What should I do with a maybe?', brief: 'One last point.'})
  assert.deepEqual(store.ask(deferred), a)
  assert.throws(() => store.ask({...deferred, quote: 'different'}), /different background/)
  assert.notEqual(a.id, b.id)
  assert.deepEqual(store.find().map(q => q.id), [original.id])
  assert.deepEqual(store.find({threadId: a.threadId, query: 'last point'}).map(q => q.id), [open.id])
  assert.equal(store.notebooks()[0].count, 4)
  const server = syncServer(store, 'secret').listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1/'
  const headers = {authorization: 'Bearer secret', 'content-type': 'application/json'}
  const send = (id: string, cardId: string) => fetch(base + 'walks', {
    method: 'POST', headers, body: JSON.stringify({attempts: [{...answer, id, cardId}]}),
  })
  assert.deepEqual(await (await fetch(base + 'cards?notebook=Mobile', {headers})).json(), {
    cards: [{...original, context: ''}],
  })
  assert.deepEqual(await (await fetch(base + 'notebooks', {headers})).json(), {notebooks: [{name: 'Mobile', count: 1}]})
  assert.deepEqual(await (await fetch(base + 'notebooks?handoff=1', {headers})).json(), {libraryId: store.library.libraryId(), notebooks: [{name: 'Mobile', count: 4}]})
  const page = async () => {
    const response = await fetch(base + 'cards?notebook=Mobile&handoff=1', {headers})
    const {cards} = await response.json() as {cards: Array<{
      id: string, context: string, quote?: string, resolved?: boolean, readAt?: string | null,
    }>}
    assert.equal(cards.length, 4)
    assert.ok(cards.every(q => q.context === ''))
    return new Map(cards.map(q => [q.id, q]))
  }
  assert.equal((await page()).get(a.id)?.quote, deferred.quote)
  for (const res of await Promise.all([send('a', a.id), send('b', b.id), send('a', a.id)])) {
    assert.equal(res.status, 200)
  }
  assert.equal((await send('a', b.id)).status, 409)
  assert.equal((await send('a', original.id)).status, 409)
  assert.deepEqual(store.review(), [])
  assert.deepEqual(store.sessions(), [])
  assert.deepEqual(store.review({sessionId: answer.sessionId, threadId: a.threadId}).map(r => r.id), ['a'])
  assert.deepEqual(store.review({threadId: b.threadId, cardId: a.id}), [])
  assert.deepEqual(store.review({threadId: b.threadId}).map(r => r.id), ['b'])
  const synced = await page()
  assert.equal(synced.get(a.id)?.resolved, true)
  assert.equal(synced.get(a.id)?.readAt, null)
  assert.equal(synced.get(open.id)?.resolved, false)
  const scoped = {threadId: a.threadId, attemptId: 'a'}
  assert.throws(() => store.markRead({...scoped, threadId: b.threadId}), /Unknown reply/)
  assert.throws(() => store.resolve({...scoped, cardId: b.id}))
  assert.throws(() => store.resolve({...scoped, cardId: open.id, attemptId: 'b'}))
  const receipt = store.markRead(scoped)
  assert.deepEqual(store.markRead(scoped), receipt)
  assert.equal((await page()).get(a.id)?.readAt, receipt.readAt)
  assert.equal(store.sessions({threadId: a.threadId})[0].pending, 0)
  assert.equal(store.sessions({threadId: b.threadId})[0].pending, 1)
  const resolved = store.resolve({...scoped, cardId: open.id})
  assert.deepEqual(store.resolve({...scoped, cardId: open.id}), resolved)
  assert.equal((await page()).get(open.id)?.resolved, true)
  assert.equal(store.review({threadId: a.threadId}).length, 1)
  assert.equal(store.review({threadId: a.threadId, pending: true}).length, 0)
  // A second phone can reconnect with a distinct off-line answer. The original read
  // receipt still belongs to the first reply.
  assert.equal((await send('second', a.id)).status, 200)
  assert.equal((await page()).get(a.id)?.readAt, null)
  assert.deepEqual(store.review({threadId: a.threadId, pending: true}).map(r => r.id), ['second'])
})

test('Git restore retains the prompt, transcript, receipt and related question without duplicating text', t => {
  const {home, store} = setup(t)
  const folder = join(home, 'Portable')
  store.library.setup(folder, true)
  const q = store.ask(deferred)
  const next = store.ask({...deferred, prompt: 'Should we wait?'})
  const scope = {threadId: q.threadId}
  store.acceptWalk({attempts: [{...answer, cardId: q.id}]})
  store.markRead({...scope, attemptId: answer.id})
  store.resolve({...scope, attemptId: answer.id, cardId: next.id})
  store.library.snapshot()
  const clone = join(home, 'Clone')
  execFileSync('git', ['clone', '-q', '--no-local', folder, clone])
  assert.equal(readdirSync(join(clone, 'replies')).length, 1)
  const restored = openStore(join(home, 'new.sqlite'))
  t.after(() => restored.close())
  restored.library.setup(clone, false)
  assert.equal(restored.library.libraryId(), store.library.libraryId())
  assert.deepEqual(restored.find(scope), store.find(scope))
  assert.deepEqual(restored.review(scope), store.review(scope))
  assert.deepEqual(restored.review({...scope, pending: true}), [])
  assert.equal(restored.review(scope)[0].transcript, answer.transcript)
  assert.partialDeepStrictEqual(restored.review(scope)[0], {quote: deferred.quote})
  assert.deepEqual(restored.cardsForSync(q.notebook), store.cardsForSync(q.notebook))
  assert.equal(restored.ask(deferred).id, q.id)
  assert.doesNotThrow(() => restored.library.snapshot())
})

test('CLI and MCP share the same one-off workflow with explicit acknowledgement', t => {
  const {store, cli, mcp} = setup(t)
  const {threadId, quote, reason, prompt, notebook} = deferred
  const scope = ['--thread-id', threadId]
  const [created, invalid] = mcp(call('ask_on_walk', deferred), call('ask_on_walk', {prompt}))
  assert.equal(invalid.isError, true)
  const q = JSON.parse(cli(['ask', ...scope, '--prompt', prompt, '--notebook', notebook, '--quote', quote, '--reason', reason]))
  assert.equal(created.structuredContent.id, q.id)
  const followUp = store.ask({...deferred, prompt: 'Am I allowed to act on an idea?'})
  store.acceptWalk({attempts: [{...answer, cardId: q.id}]})
  const [found, sessions, review, empty] = mcp(
    call('find_cards', {threadId}), call('list_sessions', {threadId}),
    call('review_attempts', {threadId, pending: true}), call('review_attempts', {pending: true}),
  )
  assert.equal(found.structuredContent.items.length, 2)
  assert.equal(sessions.structuredContent.items[0].pending, 1)
  assert.deepEqual(review.structuredContent.items, JSON.parse(cli(['review', ...scope, '--pending'])))
  assert.equal(review.structuredContent.items[0].transcript, answer.transcript)
  assert.deepEqual(empty.structuredContent.items, [])
  const attemptId = answer.id
  const [read, resolved] = mcp(
    call('mark_reply_read', {threadId, attemptId}),
    call('resolve_question', {threadId, attemptId, cardId: followUp.id}),
  )
  assert.deepEqual(read.structuredContent, JSON.parse(cli(['mark-read', ...scope, '--attempt-id', attemptId])))
  assert.deepEqual(resolved.structuredContent, JSON.parse(cli(['resolve', ...scope, '--attempt-id', attemptId, '--card-id', followUp.id])))
  assert.equal(JSON.parse(cli(['sessions', ...scope]))[0].pending, 0)
  assert.equal(JSON.parse(cli(['find', ...scope, '--query', 'idea']))[0].coveredBy, attemptId)
})

test('walks reject partial writes, atomically publish mixed replies and repair missing exports on retry', async t => {
  const {home, store} = setup(t)
  const libraryId = store.library.libraryId()
  const folder = join(home, 'Library')
  store.library.setup(folder, false)
  assert.equal(store.library.libraryId(), libraryId)
  const observer = openStore(join(home, 'memory.sqlite'))
  t.after(() => observer.close())
  assert.equal(observer.library.libraryId(), libraryId)
  const first = store.ask(deferred)
  const second = store.ask({...deferred, prompt: 'What about a maybe?'})
  const recall = store.add({prompt: 'How did we solve this?'})
  const server = syncServer(store, 'secret').listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/v1/'
  const send = (body: unknown, id = libraryId, path = 'walks') => fetch(base + path, {
    method: 'POST', body: JSON.stringify(body),
    headers: {authorization: 'Bearer secret', 'content-type': 'application/json', 'X-Latent-Memory-Library': id},
  })

  const a = {...answer, cardId: first.id}
  const b = {...answer, cardId: second.id, id: 'two'}
  const c = {...answer, cardId: recall.id, id: 'three'}
  const batch = {attempts: [a, c, b]}
  const scope = {threadId: first.threadId}
  assert.equal((await send(batch, 'other-library')).status, 412)
  assert.equal((await send(a, libraryId, 'attempts')).status, 409)
  assert.equal((await send({attempts: []})).status, 400)
  assert.equal((await send({attempts: [a, a]})).status, 400)
  assert.equal((await send({attempts: [a, {...b, sessionId: 'different'}]})).status, 400)
  assert.equal((await send({attempts: [a, {...b, audio: 'unexpected'}]})).status, 400)
  assert.equal((await send({attempts: [a, {...b, transcript: 'x'.repeat(4 * 1024 * 1024)}]})).status, 413)
  assert.equal((await send({attempts: [a, c, {...b, cardId: 'missing'}]})).status, 422)
  assert.deepEqual(observer.review(scope), [])
  assert.deepEqual(observer.review(), [])
  assert.deepEqual(readdirSync(join(folder, 'replies')), [])
  assert.deepEqual(readdirSync(join(folder, 'attempts')), [])

  const exports = join(folder, 'attempts')
  renameSync(exports, exports + '.old')
  assert.throws(() => store.acceptWalk(batch))
  assert.deepEqual(observer.review(scope).map(row => row.id), [a.id, b.id])
  assert.deepEqual(observer.review().map(row => row.id), [c.id])
  renameSync(exports + '.old', exports)
  for (const response of await Promise.all([send(batch), send(batch)])) {
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), {ids: [a.id, c.id, b.id]})
  }
  assert.equal(readdirSync(join(folder, 'replies')).length, 2)
  assert.equal(readdirSync(exports).length, 1)
  assert.equal((await send({attempts: [{...a, id: 'later'}, {...b, transcript: 'edited'}]})).status, 409)
  assert.deepEqual(observer.review(scope).map(row => row.id), [a.id, b.id])
  assert.equal(store.library.health(), 'available')
})
