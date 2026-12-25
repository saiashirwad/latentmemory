import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { fixture, oauth } from './helpers.ts'

const spaceType = 'test.local.files'
const collection = 'test.local.attachment'
const xrpc = '/xrpc/com.atproto.'

async function files(t: TestContext, extraScopes: string) {
  const credentials = await fixture(t, true)
  const { service, did } = credentials
  assert.match(service, /^http:\/\/127\.0\.0\.1:\d+$/)
  const scope = [
    'atproto',
    'space:' + spaceType + '?collection=' + collection + '&manage=create&manage=delete',
    extraScopes,
  ].join(' ')
  const session = await oauth(t, credentials, scope)
  const post = (method: string, input: object) => session.fetchHandler(`${xrpc}${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  })
  const get = (method: string, params: Record<string, string>) =>
    session.fetchHandler(`${xrpc}${method}?${new URLSearchParams(params)}`)
  const anonymous = (method: string, params: Record<string, string>) =>
    fetch(service + xrpc + method + '?' + new URLSearchParams(params), { redirect: 'error' })
  const upload = (body: Uint8Array<ArrayBuffer>, mime: string) =>
    session.fetchHandler(`${xrpc}repo.uploadBlob`, {
      method: 'POST', headers: { 'content-type': mime }, body,
    })

  async function open(skey = 'personal') {
    const { space } = await success(post('space.createSpace', {
      skey, spaceType, policy: { $type: 'com.atproto.personalspace.policy' },
    }))
    const repo = { space, repo: did }
    const key = (rkey: string) => ({ ...repo, collection, rkey })
    return {
      repo,
      attach: (rkey: string, file: object) =>
        post('space.createRecord', { ...key(rkey), record: { $type: collection, file } }),
      remove: (rkey: string) => success(post('space.deleteRecord', key(rkey))),
      getFile: (cid: string) => get('space.getBlob', { ...repo, cid }),
      list: (params: Record<string, string> = {}) => get('space.listBlobs', { ...repo, ...params }),
      cids: async () => (await success(get('space.listBlobs', repo))).cids,
      file: async (rkey: string) => (await success(get('space.getRecord', key(rkey)))).value.file,
    }
  }
  return { did, open, upload, post, anonymous }
}

async function success(request: Promise<Response>) {
  const response = await request
  const data = await response.json()
  assert.equal(response.status, 200, JSON.stringify(data))
  return data
}

async function fails(request: Promise<Response>, error: string) {
  const response = await request
  assert.equal((await response.json()).error, error)
  assert.equal(response.ok, false)
}

// One second of silence, mono 16-bit PCM at 16 kHz.
function silence() {
  const wav = Buffer.alloc(44 + 32_000)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(16_000, 24)
  wav.writeUInt32LE(32_000, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(wav.length - 44, 40)
  return wav
}

test('a Space can serve audio while its records link to the blob', { timeout: 30_000 }, async t => {
  const { did, open, upload, anonymous } = await files(t, 'blob:audio/wav')
  const space = await open()
  const audio = silence()
  const { blob } = await success(upload(audio, 'audio/wav'))
  assert.equal(blob.mimeType, 'audio/wav')
  assert.equal(blob.size, audio.length)
  const cid = blob.ref.$link
  await fails(space.getFile(cid), 'BlobNotFound')
  assert.deepEqual(await space.cids(), [])

  await fails(space.attach('bad', { ...blob, size: blob.size + 1 }), 'InvalidSize')
  await success(space.attach('first', blob))
  assert.deepEqual(await space.file('first'), blob)
  await success(space.attach('second', blob))
  assert.deepEqual(await space.cids(), [cid])
  const page = await success(space.list({ limit: '1' }))
  assert.deepEqual(page.cids, [cid])
  assert.equal(typeof page.cursor, 'string')
  assert.deepEqual((await success(space.list({ cursor: page.cursor }))).cids, [])
  await success(space.list({ limit: '1000' }))
  assert.equal((await space.list({ limit: '1001' })).status, 400)
  const download = await space.getFile(cid)
  assert.equal(download.status, 200)
  assert.equal(download.headers.get('content-type'), blob.mimeType)
  assert.deepEqual(Buffer.from(await download.arrayBuffer()), audio)
  await fails(anonymous('space.getBlob', { ...space.repo, cid }), 'AuthMissing')
  await fails(anonymous('space.listBlobs', space.repo), 'AuthMissing')
  await fails(anonymous('sync.getBlob', { did, cid }), 'BlobNotFound')
  assert.deepEqual((await success(anonymous('sync.listBlobs', { did }))).cids, [])

  await space.remove('first')
  assert.deepEqual(await space.cids(), [cid])
  await space.remove('second')
  assert.deepEqual(await space.cids(), [])
  await fails(space.getFile(cid), 'BlobNotFound')
  await fails(space.attach('stale', blob), 'BlobNotFound')
})

test('visibility follows references across Spaces and the local public repo', { timeout: 30_000 }, async t => {
  const { did, open, upload, anonymous, post } = await files(t, 'blob:text/plain repo:' + collection)
  const first = await open()
  const other = await open('other')
  const text = Buffer.from('File on the disposable PDS')
  const { blob } = await success(upload(text, 'text/plain'))
  const cid = blob.ref.$link
  await success(first.attach('first', blob))
  await fails(other.getFile(cid), 'BlobNotFound')
  await success(other.attach('other', blob))
  await success(post('space.clearRecords', first.repo))
  await fails(first.getFile(cid), 'BlobNotFound')
  assert.deepEqual(await first.cids(), [])
  assert.deepEqual(await other.cids(), [cid])

  // This public record is confined to the loopback fixture, with no relays.
  const publicKey = { repo: did, collection, rkey: 'public' }
  await success(post('repo.createRecord', { ...publicKey, record: { $type: collection, file: blob } }))
  assert.equal(await (await anonymous('sync.getBlob', { did, cid })).text(), text.toString())
  await success(post('repo.deleteRecord', publicKey))
  await fails(anonymous('sync.getBlob', { did, cid }), 'BlobNotFound')
  assert.equal(await (await other.getFile(cid)).text(), text.toString())

  const deleted = await post('space.deleteSpace', { space: other.repo.space })
  assert.ok(deleted.ok)
  await fails(other.getFile(cid), 'BlobNotFound')
  await fails(first.attach('stale', blob), 'BlobNotFound')
})

test('upload scopes and advertised per-file limit are enforced', { timeout: 30_000 }, async t => {
  const { anonymous, upload, open } = await files(t, 'blob:application/octet-stream')
  const { blobUploadLimit } = await success(anonymous('server.describeServer', {}))
  assert.equal(blobUploadLimit, 5 * 1024 * 1024)
  const bytes = new Uint8Array(blobUploadLimit + 1)
  const denied = await upload(bytes.subarray(0, 12), 'text/plain')
  assert.equal(denied.status, 403)
  const mime = 'application/octet-stream'
  const { blob } = await success(upload(bytes.subarray(0, blobUploadLimit), mime))
  assert.equal(blob.size, blobUploadLimit)
  const space = await open()
  await success(space.attach('largest', blob))
  assert.deepEqual(await space.cids(), [blob.ref.$link])
  const tooBig = await upload(bytes, mime)
  assert.equal(tooBig.status, 413)
})
