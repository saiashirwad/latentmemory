import assert from 'node:assert/strict'
import test from 'node:test'
import type { OAuthSession } from '@atproto/oauth-client-node'
import { fixture, oauth } from './helpers.ts'

const spaceType = 'test.local.notebook'
const collection = 'test.local.note'
const policy = { $type: 'com.atproto.personalspace.policy' }
const ownerScope = 'atproto space:' + spaceType +
  '?skey=mine&collection=*&action=read_self&action=create&action=update&action=delete&manage=create&manage=delete'
const agentScope = 'atproto space:' + spaceType + '?skey=mine&collection=' + collection +
  '&action=read_self&action=create'

function xrpc(session: OAuthSession) {
  const repo = session.did
  const space = 'at:space/' + repo + '/' + spaceType + '/mine'
  const ref = {space, repo}
  const get = (method: string, params: Record<string, string>) =>
    session.fetchHandler(`/xrpc/com.atproto.space.${method}?${new URLSearchParams(params)}`, {redirect: 'error'})
  const post = (method: string, body: object) =>
    session.fetchHandler(`/xrpc/com.atproto.space.${method}`, {
      method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(body), redirect: 'error',
    })
  const write = (rkey: string, text: string, type = collection) => ({
    ...ref, collection: type, rkey, validate: false, record: {$type: type, text},
  })
  return {space, ref, get, post, write}
}

test('one personal Space, two grants, read and write boundaries, archive and sign-out', {timeout: 35_000}, async t => {
  const credentials = await fixture(t, true)
  const owner = xrpc(await oauth(t, credentials, ownerScope))
  const {space, ref} = owner
  assert.equal((await owner.post('createSpace', {spaceType, skey: 'mine', policy})).status, 200)
  const agent = await oauth(t, credentials, agentScope)
  const {get, post, write} = xrpc(agent)
  const key = {...ref, collection, rkey: 'note'}
  const other = 'test.local.other'
  assert.equal((await owner.post('createRecord', write('other', 'Other collection', other))).status, 200)
  assert.equal((await post('createRecord', write('note', 'One'))).status, 200)
  assert.equal((await post('createRecord', write('other2', 'Denied', other))).status, 403)
  assert.equal((await post('putRecord', write('note', 'Denied'))).status, 403)
  assert.equal((await post('deleteRecord', key)).status, 403)
  assert.equal((await post('clearRecords', ref)).status, 403)
  assert.equal((await post('deleteSpace', {space})).status, 403)
  const otherRead = await get('listRecords', {...ref, collection: other})
  t.diagnostic('With only the note collection in the grant, listRecords(other) returned HTTP ' + otherRead.status)
  assert.equal(otherRead.status, 200)
  assert.equal((await otherRead.json()).records[0].value.text, 'Other collection')
  assert.equal((await get('listRecords', {...ref, space: space.replace('/mine', '/separate')})).status, 403)
  const archive = await get('getRepo', ref)
  assert.equal(archive.status, 200)
  assert.match(archive.headers.get('content-type') ?? '', /application\/vnd\.dasl\.star/)
  const bytes = Buffer.from(await archive.arrayBuffer())
  assert.ok(bytes.includes(Buffer.from('Other collection')))
  assert.ok(bytes.length > 100)
  await agent.signOut()
  const status = await get('getRecord', key).then(result => result.status, () => 'SDK session unavailable')
  t.diagnostic('Read after OAuth SDK signOut returned ' + status)
  assert.notEqual(status, 200)
  assert.equal((await owner.get('getRecord', key)).status, 200)
})

test('replace, delete twice, clear a repo and delete the personal Space', {timeout: 35_000}, async t => {
  const credentials = await fixture(t, true)
  const {space, ref, get, post, write} = xrpc(await oauth(t, credentials, ownerScope))
  const create = () => post('createSpace', {spaceType, skey: 'mine', policy})
  assert.equal((await create()).status, 200)
  const key = {...ref, collection, rkey: 'note'}
  assert.equal((await post('createRecord', write('note', 'One'))).status, 200)
  assert.equal((await (await post('createRecord', write('note', 'Two'))).json()).error, 'RecordAlreadyExists')
  assert.equal((await post('putRecord', write('note', 'Two'))).status, 200)
  assert.equal((await (await get('getRecord', key)).json()).value.text, 'Two')
  assert.equal((await post('deleteRecord', key)).status, 200)
  assert.equal((await post('deleteRecord', key)).status, 200)
  assert.equal((await (await get('getRecord', key)).json()).error, 'RecordNotFound')
  assert.equal((await post('putRecord', write('note', 'Back'))).status, 200)
  assert.equal((await post('createRecord', write('two', 'Second'))).status, 200)
  assert.equal((await post('clearRecords', ref)).status, 200)
  assert.deepEqual((await (await get('listRecords', {...ref, collection})).json()).records, [])
  assert.equal((await get('getSpace', {space})).status, 200)
  assert.equal((await post('createRecord', write('note', 'Before deletion'))).status, 200)
  const deleted = await post('deleteSpace', {space})
  assert.ok(deleted.ok)
  const after = await get('getSpace', {space})
  const records = await get('listRecords', {...ref, collection})
  const recreated = await create()
  t.diagnostic('After deleteSpace, getSpace HTTP ' + after.status + ', listRecords HTTP ' + records.status +
    ', recreate same key HTTP ' + recreated.status)
  assert.equal((await after.json()).error, 'SpaceNotFound')
  assert.deepEqual((await records.json()).records, [])
  assert.equal(recreated.status, 200)
  assert.deepEqual((await (await get('listRecords', {...ref, collection})).json()).records, [])
})

test('upper bound for a single note and list page on this PDS', {timeout: 35_000}, async t => {
  const credentials = await fixture(t, true)
  const {ref, get, post, write} = xrpc(await oauth(t, credentials, ownerScope))
  assert.equal((await post('createSpace', {spaceType, skey: 'mine', policy})).status, 200)
  for (const length of [1_000_000, 1_000_001]) {
    const key = String(length)
    const overhead = Buffer.byteLength(JSON.stringify(write(key, '')))
    const body = write(key, 'x'.repeat(length - overhead))
    assert.equal(Buffer.byteLength(JSON.stringify(body)), length)
    const response = await post('createRecord', body)
    t.diagnostic('JSON envelope ' + length + ' bytes → HTTP ' + response.status)
    assert.equal(response.status, length === 1_000_000 ? 200 : 413)
  }
  assert.equal((await get('listRecords', {...ref, collection, limit: '1000', excludeValues: 'true'})).status, 200)
  assert.equal((await get('listRecords', {...ref, collection, limit: '1001', excludeValues: 'true'})).status, 400)
})
