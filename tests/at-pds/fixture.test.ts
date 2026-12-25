import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import test from 'node:test'

test('only the full test session can read the personal record', { timeout: 30_000 }, async (t) => {
  const server = spawn(process.execPath, [join(import.meta.dirname, 'serve.ts')], {
    env: { ...process.env, LM_TEST_PDS_PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  t.after(async () => {
    if (server.exitCode === null) server.kill('SIGTERM')
    await exited
  })
  const lines = createInterface({ input: server.stdout })
  const { value: path } = await lines[Symbol.asyncIterator]().next()
  assert.ok(path, 'PDS did not return the path to test credentials')
  assert.equal((await stat(path)).mode & 0o777, 0o600)
  const { service, identifier, password, did } = JSON.parse(await readFile(path, 'utf8'))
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

  server.kill('SIGTERM')
  const [code] = await exited
  assert.equal(code, 0)
  await assert.rejects(stat(path), { code: 'ENOENT' })
})
