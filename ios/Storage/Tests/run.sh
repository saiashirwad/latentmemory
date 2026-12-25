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
import {createServer} from 'node:http'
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
const accepted = []
// Make one page fail to test atomic downloads across multiple notebooks.
api.prependListener('request', (request, response) => {
  if (request.url.endsWith('notebook=Fail')) request.headers.authorization = ''
  if (request.url.startsWith('/v1/cards') || request.url.startsWith('/v1/notebooks')) {
    assert.equal(new URL(request.url, 'http://localhost').searchParams.get('handoff'), '1')
  }
  if (request.url === '/v1/attempts' || request.url === '/v1/walks') response.once('finish', () => {
    if (response.statusCode === 200) accepted.push(request.url)
  })
  if (request.url.endsWith('notebook=Recorder')) {
    const [reply] = store.review({threadId: 'recorder', pending: true})
    if (reply) store.markRead({threadId: 'recorder', attemptId: reply.id})
  }
})
// Reject one walk, omit part of another acknowledgement, accept a third.
const attempts = new Map()
const partial = createServer(async (request, response) => {
  if (request.method === 'GET') return api.emit('request', request, response)
  assert.equal(request.url, '/v1/walks')
  let body = ''
  for await (const chunk of request) body += chunk
  const {attempts: rows} = JSON.parse(body)
  const session = rows[0].sessionId
  const ids = rows.map(row => row.id)
  assert.ok(rows.every(row => row.sessionId === session))
  if (attempts.has(session)) assert.deepEqual(ids, attempts.get(session))
  const first = !attempts.has(session)
  attempts.set(session, ids)
  if (session === 'old') response.statusCode = 404
  if (session === 'conflict' && first) response.statusCode = 409
  response.end(JSON.stringify({ids: session === 'partial' && first ? ids.slice(0, 1) : ids}))
})
partial.listen(0, '127.0.0.1')
await once(partial, 'listening')
api.listen(0, '127.0.0.1')
await once(api, 'listening')
try {
  const child = spawn(dir + '/check', [dir, ...[api, partial].map(server => 'http://127.0.0.1:' + server.address().port)], {stdio:'inherit'})
  assert.equal((await once(child, 'exit'))[0], 0)
  const attempts = store.review({pending:true})
  assert.equal(attempts.length, 1)
  assert.equal(attempts[0].transcript, '   Answer\non café   ')
  assert.equal(attempts[0].sessionId, 'session-b')
  // A legacy write, its retry, and exactly two posts of the two-answer walk.
  assert.deepEqual(accepted, ['/v1/attempts', '/v1/walks', '/v1/walks', '/v1/walks'])
  assert.deepEqual(store.review({threadId:'recorder'}).map(r => r.transcript), ['Wait until I end the walk.'])
  assert.deepEqual(store.review({threadId:'shop', pending:true}).map(r => r.transcript), ['Refund the buyer.'])
  assert.deepEqual(store.review({threadId:'recorder', pending:true}), [])
  console.log('PASS  atomic release, durable clips, isolated threads and profiles, receipts and retry-safe sync')
} finally {
  partial.close()
  api.close()
  store.close()
}
JS
