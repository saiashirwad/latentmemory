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
import {openStore} from './mac/store.mjs'
import {syncServer} from './mac/sync.mjs'

const dir = process.argv[2]
const store = openStore(dir + '/test.sqlite')
store.add({notebook: 'C++ & Rust', prompt: 'What does Pin guarantee?'})
store.add({notebook: 'Unselected', prompt: 'Skip me'})
const api = syncServer(store, 'correct')
// Make one page fail to test atomic downloads across multiple notebooks.
api.prependListener('request', request => {
  if (request.url.endsWith('notebook=Fail')) request.headers.authorization = ''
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
  console.log('PASS  atomic local recovery, isolated profiles, selected downloads and retry-safe sync')
} finally {
  api.close()
  store.close()
}
JS
