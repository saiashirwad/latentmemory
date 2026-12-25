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
  return {home, store, cli}
}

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
  const {store, cli} = setup(t)
  const call = (name: string, args?: object) => ({method: 'tools/call', params: {name, arguments: args}})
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
  const [list, created, invalid] = mcp(
    {method: 'tools/list'}, call('add_card', {prompt: 'What is Pin?'}), call('add_card', {prompt: 42}),
  )
  assert.equal(list.tools.length, 6)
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
