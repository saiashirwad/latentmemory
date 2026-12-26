import assert from 'node:assert/strict'
import { startPds } from './fixture.ts'
import type { TestContext } from 'node:test'
import {
  buildAtprotoLoopbackClientMetadata, NodeOAuthClient, requestLocalLock,
  type NodeSavedSession, type NodeSavedState,
} from '@atproto/oauth-client-node'

export async function fixture(t: TestContext, oauth: boolean) {
  const pds = await startPds(oauth)
  t.after(() => pds[Symbol.asyncDispose]())
  return pds.credentials
}

export function memory<T>() {
  const map = new Map<string, T>()
  return {
    get: (key: string) => map.get(key),
    set: (key: string, value: T) => { map.set(key, value) },
    del: (key: string) => { map.delete(key) },
  }
}

export async function oauth(
  t: TestContext,
  { did, plcDirectoryUrl, consentURL, identifier }: Awaited<ReturnType<typeof fixture>>,
  scope: string,
) {
  const clientMetadata = buildAtprotoLoopbackClientMetadata({
    scope, redirect_uris: ['http://127.0.0.1:6001/callback'],
  })
  const client = new NodeOAuthClient({
    clientMetadata, allowHttp: true, plcDirectoryUrl, requestLock: requestLocalLock,
    handleResolver: { resolve: async handle => { assert.equal(handle, identifier); return did } },
    stateStore: memory<NodeSavedState>(), sessionStore: memory<NodeSavedSession>(),
  })
  t.after(() => client[Symbol.asyncDispose]())
  const consent = (url: string) => fetch(consentURL, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url }),
  })
  const login = await client.authorize(did, { scope })
  const result = await consent(login.href)
  assert.ok(result.ok)
  const { redirect } = await result.json()
  const { session } = await client.callback(new URL(redirect).searchParams)
  assert.equal(session.did, did)
  return session
}
