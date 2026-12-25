import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {NodeOAuthClient, type NodeSavedSession, type NodeSavedState, type OAuthSession, type NodeOAuthClientOptions} from '@atproto/oauth-client-node'
import {isValidDid, isValidHandle} from '@atproto/syntax'
import lockfile from 'proper-lockfile'
import {InputError} from './records.ts'

import {spaceScope, type Account} from './personal-space.ts'

export type {Account}
export const library = {spaceType: 'app.latentmemory.library', skey: 'personal', collection: 'app.latentmemory.entry'}
export const authHome = resolve(process.env.LM_AT_HOME || join(homedir(), 'Library/Application Support/LatentMemoryAT'))
const scope = spaceScope(library, ['read_self', 'create'], true)
const port = 48137
const callback = 'http://127.0.0.1:' + port + '/callback'
const clientId = 'http://localhost?' + new URLSearchParams({scope, redirect_uri: callback})

function privatePath(path: string, directory: boolean) {
  const stat = lstatSync(path)
  if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw new InputError('AT login needs a private directory (700) and private credentials (600).')
  }
}

// Only the local test PDS uses password sessions. Never send test credentials
// beyond a literal loopback origin, including through a redirect.
export async function fixtureAccount(path: string): Promise<Account> {
  privatePath(path, false)
  const {service, identifier, password, did} = JSON.parse(readFileSync(path, 'utf8'))
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(service) || identifier !== 'walker.test' || !isValidDid(did)) {
    throw new InputError('Expected a disposable account from tests/at-pds/serve.ts.')
  }
  const reply = await fetch(service + '/xrpc/com.atproto.server.createSession', {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({identifier, password}),
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  if (!reply.ok) throw new InputError('Test account login failed.')
  const session = await reply.json()
  if (session.did !== did || !session.accessJwt) throw new InputError('Unexpected test identity.')
  return {
    did: session.did,
    fetchHandler: (path, init) => {
      const headers = new Headers(init?.headers)
      headers.set('authorization', 'Bearer ' + session.accessJwt)
      return fetch(service + path, {...init, headers, redirect: 'error'})
    },
  }
}

function browser(url: URL) {
  console.error('Approve Latent Memory in your browser.\n' + url)
  if (process.platform === 'darwin') execFile('open', [url.href], () => {})
}

type Resolver = Pick<NodeOAuthClientOptions, 'allowHttp' | 'plcDirectoryUrl' | 'handleResolver'>

export function oauth(home = authHome, resolver: Resolver = {}) {
  mkdirSync(home, {mode: 0o700, recursive: true})
  privatePath(home, true)
  const file = join(home, 'session.json')
  const read = (): NodeSavedSession | undefined => {
    if (!existsSync(file)) return
    privatePath(file, false)
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  const active = () => read()?.tokenSet.sub
  const remove = () => rmSync(file, {force: true})
  const states = new Map<string, NodeSavedState>()
  // An issuer can return a different account than the login hint. The SDK
  // persists credentials inside callback(), before its promise resolves.
  let loginDid: string | undefined
  const client = new NodeOAuthClient({
    ...resolver,
    clientMetadata: {
      client_id: clientId, redirect_uris: [callback], scope, token_endpoint_auth_method: 'none',
      response_types: ['code'], grant_types: ['authorization_code', 'refresh_token'], dpop_bound_access_tokens: true,
    },
    stateStore: {
      get: key => states.get(key),
      set(key, value) { states.set(key, value) },
      del(key) { states.delete(key) },
    },
    sessionStore: {
      get(did) {
        if (loginDid && did !== loginDid) return
        const session = read()
        if (session?.tokenSet.sub === did) return session
      },
      set(did, session) {
        if (session.tokenSet.sub !== did || (loginDid && did !== loginDid)) {
          throw new InputError('The account approved in the browser differs from the requested AT handle.')
        }
        const current = active()
        if (current && current !== did) throw new InputError('Run lm-at logout before changing accounts.')
        const temp = file + '.' + randomUUID()
        try {
          writeFileSync(temp, JSON.stringify(session), {mode: 0o600, flag: 'wx', flush: true})
          renameSync(temp, file)
        } finally { rmSync(temp, {force: true}) }
      },
      del(did) { if ((!loginDid || did === loginDid) && active() === did) remove() },
    },
    // A CLI and a long-running MCP process must not rotate a refresh token twice.
    async requestLock(_, run) {
      const release = await lockfile.lock(home, {retries: {retries: 30, minTimeout: 50, maxTimeout: 500}})
      try { return await run() } finally { await release() }
    },
  })
  return {
    active,
    async restore(expectedDid?: string) {
      const did = active()
      if (!did) throw new InputError('Sign in first with lm-at login <handle>.')
      if (expectedDid && did !== expectedDid) throw new InputError('The AT account changed. Restart the AT agent to switch.')
      return client.restore(did)
    },
    async logout() {
      const did = active()
      if (!did) return
      try { await (await client.restore(did, false)).signOut() }
      finally { if (active() === did) remove() }
    },
    async login(handle: string, openBrowser: (url: URL) => void | Promise<void> = browser) {
      if (!isValidHandle(handle)) throw new InputError('Use an AT handle, for example alice.bsky.social.')
      if (active()) throw new InputError('Run lm-at logout before signing in again.')
      const signal = AbortSignal.timeout(30_000)
      const {did} = await client.identityResolver.resolve(handle, {signal})
      const result = Promise.withResolvers<OAuthSession>()
      let accepting = true
      await using server = createServer(async (req, res) => {
        const url = URL.parse(req.url ?? '/', callback)
        if (!url || !accepting || req.method !== 'GET' || req.headers.host !== '127.0.0.1:' + port ||
            url.origin + url.pathname !== callback || !states.has(url.searchParams.get('state') ?? '')) {
          res.writeHead(404).end()
          return
        }
        accepting = false
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Content-Type', 'text/plain; charset=utf-8')
        res.setHeader('Referrer-Policy', 'no-referrer')
        try {
          loginDid = did
          const {session} = await client.callback(url.searchParams)
          res.end('Connected to Latent Memory. You can close this tab.')
          result.resolve(session)
        } catch {
          res.writeHead(400).end('Sign-in failed. Try again from the terminal.')
          result.reject(new InputError('AT sign-in failed. Approve the same account you requested.'))
        } finally { loginDid = undefined }
      }).listen(port, '127.0.0.1')
      await once(server, 'listening')
      const url = await client.authorize(did, {scope, signal})
      void Promise.resolve(openBrowser(url)).catch(result.reject)
      const timeout = setTimeout(() => result.reject(new InputError('Sign-in timed out.')), 180_000)
      try { return await result.promise } finally { clearTimeout(timeout) }
    },
    [Symbol.asyncDispose]: () => client[Symbol.asyncDispose](),
  }
}
