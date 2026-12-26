import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {NodeOAuthClient, type NodeSavedSession, type NodeSavedState, type OAuthSession, type NodeOAuthClientOptions} from '@atproto/oauth-client-node'
import {isValidHandle} from '@atproto/syntax'
import lockfile from 'proper-lockfile'

export class LoginError extends Error {}

export function privatePath(path: string, directory: boolean) {
  const stat = lstatSync(path)
  if (!(directory ? stat.isDirectory() : stat.isFile()) || stat.uid !== process.getuid?.() || (stat.mode & 0o077)) {
    throw new LoginError('AT login needs a private directory (700) and private credentials (600).')
  }
}

function browser(url: URL) {
  console.error('Approve access in your browser.\n' + url)
  if (process.platform === 'darwin') execFile('open', [url.href], () => {})
}

export type Resolver = Pick<NodeOAuthClientOptions, 'allowHttp' | 'plcDirectoryUrl' | 'handleResolver'>

// A separate credential directory and loopback port per app. Omit the
// registration only for a development client (including disposable tests).
type Registration = {client_id: `https://${string}`, client_name: string, scope: string, redirect_uris: readonly string[]}
type SavedSession = NodeSavedSession & {clientId: string}

export function personalOAuth(options: {
  home: string, port: number, scope: string, registration?: Registration
}, resolver: Resolver = {}) {
  const {home, port, scope} = options
  const callback = 'http://127.0.0.1:' + port + '/callback'
  mkdirSync(home, {mode: 0o700, recursive: true})
  privatePath(home, true)
  const file = join(home, 'session.json')
  const read = (): SavedSession | undefined => {
    if (!existsSync(file)) return
    privatePath(file, false)
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  const saved = read()
  const registration = options.registration
  if (registration && (registration.scope !== scope || !registration.redirect_uris.includes(callback))) {
    throw new LoginError('The requested permissions or callback differ from the published registration.')
  }
  const clientId = registration?.client_id ?? 'http://localhost?' + new URLSearchParams({scope, redirect_uri: callback})
  if (saved && saved.clientId !== clientId) throw new LoginError('The OAuth client changed. Use its original session directory.')
  const active = () => read()?.tokenSet.sub
  const remove = () => rmSync(file, {force: true})
  const states = new Map<string, NodeSavedState>()
  // An issuer can return a different account than the login hint. The SDK
  // persists credentials inside callback(), before its promise resolves.
  let loginDid: string | undefined
  const client = new NodeOAuthClient({
    ...resolver,
    clientMetadata: {
      ...(registration ? {application_type: 'native', client_name: registration.client_name} : {}),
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
          throw new LoginError('The account approved in the browser differs from the requested AT handle.')
        }
        const current = active()
        if (current && current !== did) throw new LoginError('Sign out before changing accounts.')
        const temp = file + '.' + randomUUID()
        try {
          writeFileSync(temp, JSON.stringify({...session, clientId}), {mode: 0o600, flag: 'wx', flush: true})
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
  async function restore(expectedDid?: string) {
    const did = active()
    if (!did) throw new LoginError('Sign in first with ./lm login <handle>.')
    if (expectedDid && did !== expectedDid) throw new LoginError('The AT account changed. Restart the client to switch.')
    try {
      // The SDK reads the latest grant under requestLock, rotating only when due.
      return await client.restore(did)
    } catch (error) {
      if (!active()) throw new LoginError('The session ended. Sign in again with ./lm login <handle>.')
      throw error
    }
  }
  return {
    active, restore,
    async logout() {
      const did = active()
      if (!did) return
      try { await (await client.restore(did, false)).signOut() }
      finally { if (active() === did) remove() }
    },
    async login(handle: string, openBrowser: (url: URL) => void | Promise<void> = browser) {
      if (!isValidHandle(handle)) throw new LoginError('Use an AT handle, for example alice.bsky.social.')
      const signal = AbortSignal.timeout(30_000)
      const {did} = await client.identityResolver.resolve(handle, {signal})
      // Setup may run again for a new agent host. A renamed handle is fine,
      // but never silently rebind an existing session to another account.
      const current = active()
      if (current) {
        if (current !== did) throw new LoginError('Sign out before changing accounts.')
        return restore(did)
      }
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
          res.end('Connected. You can close this tab.')
          result.resolve(session)
        } catch {
          res.writeHead(400).end('Sign-in failed. Try again from the terminal.')
          result.reject(new LoginError('AT sign-in failed. Approve the same account you requested.'))
        } finally { loginDid = undefined }
      }).listen(port, '127.0.0.1')
      await once(server, 'listening')
      const url = await client.authorize(did, {scope, signal})
      void Promise.resolve(openBrowser(url)).catch(result.reject)
      const timeout = setTimeout(() => result.reject(new LoginError('Sign-in timed out.')), 180_000)
      try { return await result.promise } finally { clearTimeout(timeout) }
    },
    [Symbol.asyncDispose]: () => client[Symbol.asyncDispose](),
  }
}
