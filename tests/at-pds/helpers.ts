import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import type { TestContext } from 'node:test'
import {
  buildAtprotoLoopbackClientMetadata, NodeOAuthClient, requestLocalLock,
  type NodeSavedSession, type NodeSavedState,
} from '@atproto/oauth-client-node'

export async function fixture(t: TestContext, oauth: boolean) {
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
