import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, oauth } from './helpers.ts'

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

test('OAuth grants access to one personal Space', { timeout: 30_000 }, async t => {
  const credentials = await fixture(t, true)
  const invalid = await fetch(credentials.consentURL, {
    method: 'POST', body: JSON.stringify({ url: 'https://example.org/oauth/authorize' }),
  })
  assert.equal(invalid.status, 400)
  const scope = 'atproto space:test.local.oauth?skey=personal&manage=create&action=read_self&action=create&collection=test.local.message'
  const session = await oauth(t, credentials, scope)
  const create = (skey: string) => session.fetchHandler('/xrpc/com.atproto.space.createSpace', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      spaceType: 'test.local.oauth', skey, policy: { $type: 'com.atproto.personalspace.policy' },
    }),
  })
  assert.equal((await create('personal')).status, 200)
  assert.equal((await create('another')).status, 403)
})
