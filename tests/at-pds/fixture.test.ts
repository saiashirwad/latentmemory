import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test, { type TestContext } from 'node:test'
import {
  buildAtprotoLoopbackClientMetadata, NodeOAuthClient, requestLocalLock,
  type NodeSavedSession, type NodeSavedState,
} from '@atproto/oauth-client-node'

async function fixture(t: TestContext, oauth: boolean) {
  const server = spawn(process.execPath, [join(import.meta.dirname, 'serve.ts')], {
    env: { ...process.env, LM_TEST_PDS_PORT: '0', LM_TEST_PDS_OAUTH: oauth ? '1' : '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  t.after(async () => {
    server.kill('SIGTERM')
    const [code] = await exited
    assert.equal(code, 0)
    if (path) await assert.rejects(stat(path), { code: 'ENOENT' })
  })
  const lines = createInterface({ input: server.stdout })
  const { value: path } = await lines[Symbol.asyncIterator]().next()
  assert.ok(path, 'PDS did not return the path to test credentials')
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  return JSON.parse(await readFile(path, 'utf8'))
}

test('public and app-password sessions cannot read personal records', { timeout: 30_000 }, async (t) => {
  const { service, identifier, password, did, consentURL } = await fixture(t, false)
  assert.equal(consentURL, undefined)
  assert.match(service, /^http:\/\/127\.0\.0\.1:\d+$/)

  async function call(name: string, body: object, token?: string) {
    const response = await fetch(service + '/xrpc/com.atproto.' + name, {
      headers: { 'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
      method: 'POST', body: JSON.stringify(body),
    })
    assert.ok(response.ok, name + ' failed (HTTP ' + response.status + ')')
    return response.json()
  }

  const { accessJwt, didDoc } = await call('server.createSession', { identifier, password })
  assert.equal(didDoc.id, did)
  const policy = { $type: 'com.atproto.personalspace.policy' }
  const spaceType = 'test.local.probe'
  const { space } = await call('space.createSpace', { spaceType, skey: 'personal', policy }, accessJwt)
  const collection = 'test.local.message'
  const record = { $type: collection, text: 'Only in the Space' }
  await call('space.createRecord', {
    space, repo: did, collection, rkey: 'probe', record,
  }, accessJwt)

  const base = service + '/xrpc/com.atproto.'
  const read = base + 'space.listRecords?' + new URLSearchParams({ space, repo: did, collection })
  const list = (token: string) => fetch(read, { headers: { authorization: 'Bearer ' + token } })
  assert.deepEqual((await (await list(accessJwt)).json()).records[0].value, record)
  const app = await call('server.createAppPassword', { name: 'local-only' }, accessJwt)
  const restricted = await call('server.createSession', { identifier, password: app.password })
  assert.equal((await (await list(restricted.accessJwt)).json()).error, 'InvalidToken')
  assert.equal((await (await fetch(read)).json()).error, 'AuthMissing')
  const publicRead = base + 'repo.listRecords?' + new URLSearchParams({ repo: did, collection })
  assert.deepEqual((await (await fetch(publicRead)).json()).records, [])
})

function memory<T>() {
  const map = new Map<string, T>()
  return {
    get: (key: string) => map.get(key),
    set: (key: string, value: T) => { map.set(key, value) },
    del: (key: string) => { map.delete(key) },
  }
}

test('OAuth grants access to one personal Space', { timeout: 30_000 }, async t => {
  const { did, plcDirectoryUrl, consentURL, identifier } = await fixture(t, true)
  const scope = 'atproto space:test.local.oauth?skey=personal&manage=create&action=read_self&action=create&collection=test.local.message'
  const clientMetadata = buildAtprotoLoopbackClientMetadata({
    scope, redirect_uris: ['http://127.0.0.1:6001/callback'],
  })
  await using client = new NodeOAuthClient({
    clientMetadata, allowHttp: true, plcDirectoryUrl, requestLock: requestLocalLock,
    handleResolver: { resolve: async handle => { assert.equal(handle, identifier); return did } },
    stateStore: memory<NodeSavedState>(), sessionStore: memory<NodeSavedSession>(),
  })
  const consent = (url: string) => fetch(consentURL, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }),
  })
  assert.equal((await consent('https://example.org/oauth/authorize')).status, 400)
  const login = await client.authorize(did, { scope })
  const result = await consent(login.href)
  assert.ok(result.ok)
  const { redirect } = await result.json()
  const { session } = await client.callback(new URL(redirect).searchParams)
  assert.equal(session.did, did)
  const create = (skey: string) => session.fetchHandler('/xrpc/com.atproto.space.createSpace', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      spaceType: 'test.local.oauth', skey, policy: { $type: 'com.atproto.personalspace.policy' },
    }),
  })
  assert.equal((await create('personal')).status, 200)
  assert.equal((await create('another')).status, 403)
})
