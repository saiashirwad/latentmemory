// Opt-in smoke test. Stop at the consent URL, before identifying a user or
// invoking a browser. Discard the proof key and never log the request URI.
import assert from 'node:assert/strict'
import {NodeOAuthClient} from '@atproto/oauth-client-node'
import {clients} from '../auth/clients.ts'

for (const [name, metadata] of Object.entries(clients)) {
  const signal = AbortSignal.timeout(30_000)
  const response = await fetch(metadata.client_id, {redirect: 'error', signal})
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type') ?? '', /^application\/json\b/)
  assert.deepEqual(await response.json(), metadata)
  const redirect = name === 'ios' ? 'http://127.0.0.1:51973/' : metadata.redirect_uris[0]
  await using client = new NodeOAuthClient({
    clientMetadata: {...metadata, redirect_uris: [redirect],
      grant_types: [...metadata.grant_types], response_types: [...metadata.response_types]},
    stateStore: {get() { return undefined }, set() {}, del() {}},
    sessionStore: {get() { return undefined }, set() { assert.fail('Unexpected sign-in') }, del() {}},
    requestLock: (_, run) => run(),
  })
  const url = await client.authorize('https://bsky.social', {signal})
  assert.equal(url.origin, 'https://bsky.social')
  assert.equal(url.searchParams.get('client_id'), metadata.client_id)
  assert.ok(url.searchParams.get('request_uri'))
  console.log('Accepted by bsky.social', metadata.client_id)
}
