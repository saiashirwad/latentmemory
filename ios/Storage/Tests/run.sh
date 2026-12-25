#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
swiftc -swift-version 5 ios/Storage/*.swift ios/Storage/Tests/WalkTests.swift -o "$scratch/check"
node --input-type=module - "$scratch" <<'JS'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {openStore} from './mac/store.ts'
import {syncServer} from './mac/sync.ts'

const dir = process.argv[2]
const store = openStore(dir + '/test.sqlite')
store.add({notebook: 'C++ & Rust', prompt: 'What does Pin guarantee?'})
store.add({notebook: 'Unselected', prompt: 'Skip me'})
store.ask({notebook: 'Recorder', threadId: 'recorder', prompt: 'When should I read your answers?',
  quote: 'Leave it for my walk.', reason: 'When can I act?', brief: 'The recorder is ready.'})
store.ask({notebook: 'Shop', threadId: 'shop', prompt: 'What if the payment arrived late?',
  quote: 'Decide later.', reason: 'I need a refund policy.'})
const api = syncServer(store, 'correct')
let accepted = 0
// Make one page fail to test atomic downloads across multiple notebooks.
api.prependListener('request', (request, response) => {
  if (request.url.endsWith('notebook=Fail')) request.headers.authorization = ''
  if (request.url === '/v1/attempts') response.once('finish', () => {
    if (response.statusCode === 200) accepted++
  })
  if (request.url.endsWith('notebook=Recorder')) {
    const [reply] = store.review({threadId: 'recorder', pending: true})
    if (reply) store.markRead({threadId: 'recorder', attemptId: reply.id})
  }
})
api.listen(0, '127.0.0.1')
await once(api, 'listening')
try {
  const child = spawn(dir + '/check', [dir, 'http://127.0.0.1:' + api.address().port], {stdio:'inherit'})
  assert.equal((await once(child, 'exit'))[0], 0)
  const attempts = store.review({pending:true})
  assert.equal(attempts.length, 1)
  assert.equal(attempts[0].transcript, '   Answer\non café   ')
  assert.equal(attempts[0].sessionId, 'session-b')
  // One recall, one reply per thread, two simulated lost acknowledgments.
  assert.equal(accepted, 5)
  assert.deepEqual(store.review({threadId:'recorder'}).map(r => r.transcript), ['Wait until I end the walk.'])
  assert.deepEqual(store.review({threadId:'shop', pending:true}).map(r => r.transcript), ['Refund the buyer.'])
  assert.deepEqual(store.review({threadId:'recorder', pending:true}), [])
  console.log('PASS  atomic release, durable clips, isolated threads and profiles, receipts and retry-safe sync')
} finally {
  api.close()
  store.close()
}
JS
