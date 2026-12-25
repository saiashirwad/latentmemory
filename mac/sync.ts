import {Effect} from 'effect'
import type {IncomingMessage} from 'node:http'
import type {Store} from './store.ts'
type Speech = ((req: IncomingMessage) => Promise<{transcript: string}>) | null
import {execFile} from 'node:child_process'
import {randomBytes, timingSafeEqual} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {isIPv4} from 'node:net'
import {networkInterfaces} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {InputError} from './records.ts'

export function pairingToken(home: string) {
  const path = join(home, 'token')
  try {
    writeFileSync(path, randomBytes(32).toString('base64url'), {flag: 'wx', mode: 0o600})
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const token = readFileSync(path, 'utf8').trim()
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid pairing token file')
  return token
}

async function readJSON(req: IncomingMessage, maxMiB: number) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new InputError('Expected application/json', 415)
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > maxMiB * 1024 * 1024) throw new InputError(`Request exceeds ${maxMiB} MiB`, 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)))
  } catch {
    throw new InputError('Invalid JSON')
  }
}

export function syncServer(store: Store, token: string, speech: Speech = null) {
  const secret = Buffer.from('Bearer ' + token)
  return createServer({requestTimeout: 30000}, async (req, res) => {
    const respond = (code: number, obj: unknown) => {
      res.writeHead(code, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
      res.end(JSON.stringify(obj))
    }
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const header = req.headers.authorization ?? ''
      const libraryId = store.library.libraryId()
      const expected = req.headers['x-latent-memory-library']
      if (expected !== undefined && expected !== libraryId) {
        return respond(412, {error: 'This Mac is serving a different library.'})
      }
      const key = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(header)?.[1]
      if (req.method === 'HEAD' && url.pathname === '/v1/pair') {
        return respond(key && store.pairing.valid(key) ? 204 : 401, {})
      }
      if (req.method === 'POST' && url.pathname === '/v1/pair') {
        const credential = key && store.pairing.redeem(key)
        return credential ? respond(200, {token: credential, libraryId}) : respond(401, {error: 'Invalid or expired invitation'})
      }
      const auth = Buffer.from(header)
      const master = auth.length === secret.length && timingSafeEqual(auth, secret)
      if (!master && !(key && store.pairing.authorize(key))) {
        return respond(401, {error: 'Pairing token required'})
      }
      // An older client would schedule a one-off like a recurring recall card.
      const handoff = url.searchParams.get('handoff') === '1'
      const identity = handoff ? {libraryId} : {}
      const upload = async (maxMiB: number) => {
        const body = await readJSON(req, maxMiB)
        if (store.library.libraryId() !== libraryId) throw new InputError('Library changed during upload', 412)
        return body
      }
      switch (`${req.method} ${url.pathname}`) {
        case 'GET /v1/notebooks':
          return respond(200, {...identity, notebooks: store.notebooks(handoff)})
        case 'GET /v1/cards': {
          const notebook = url.searchParams.get('notebook')
          if (!notebook) throw new InputError('Choose a notebook')
          return respond(200, {...identity, cards: store.cardsForSync(notebook, handoff)})
        }
        case 'POST /v1/simulator/speech':
          if (!speech) return respond(404, {error: 'Unknown endpoint'})
          return respond(200, await speech(req))
        case 'POST /v1/walks':
          return respond(200, store.acceptWalk(await upload(32)))
        case 'POST /v1/attempts':
          return respond(200, store.accept(await upload(4)))
        default:
          return respond(404, {error: 'Unknown endpoint'})
      }
    } catch (error) {
      if (error instanceof InputError) return respond(error.status, {error: error.message})
      console.error('Sync failed', error instanceof Error ? error.name : 'Unexpected error')
      respond(500, {error: 'Could not complete sync'})
    }
  })
}

// A stopped Tailscale client can still report a cached address. Require a running
// client and an assigned local Tailscale IPv4. Never bind to all interfaces.
export function activeIP(status: {BackendState: string, TailscaleIPs?: string[]}, interfaces: Record<string, {address: string}[] | undefined>) {
  if (status.BackendState !== 'Running') return
  const assigned = Object.values(interfaces).flat().map(i => i?.address)
  return status.TailscaleIPs?.find(ip =>
    isIPv4(ip) && ip.startsWith('100.') && Number(ip.split('.')[1]) >= 64 &&
    Number(ip.split('.')[1]) <= 127 && assigned.includes(ip))
}

export async function tailnetIP() {
  const interfaces = networkInterfaces()
  if (!Object.values(interfaces).flat().some(i => i?.address.startsWith('100.'))) return
  try {
    const {stdout} = await promisify(execFile)('tailscale', ['status', '--json'], {
      timeout: 5000, maxBuffer: 8 * 1024 * 1024,
    })
    return activeIP(JSON.parse(stdout), interfaces)
  } catch {
    return undefined
  }
}

export function serve(store: Store, token: string, port: number, tailscale: boolean, speech: Speech = null) {
  const listen = (host: string) => Effect.acquireRelease(
    Effect.sync(() => syncServer(store, token, host === '127.0.0.1' ? speech : null)),
    server => Effect.sync(() => { server.close(); server.closeAllConnections() }),
  ).pipe(Effect.tap(server => Effect.callback<void, Error>(resume => {
    server.once('error', error => resume(Effect.fail(error)))
    server.listen(port, host, () => {
      console.error(`Latent Memory on http://${host}:${port}`)
      resume(Effect.void)
    })
  })))

  return Effect.gen(function*() {
    yield* listen('127.0.0.1')
    if (!tailscale) return yield* Effect.never
    // Each address owns a scope. Disconnecting closes all its connections
    // before we bind a new address. Loopback survives VPN restarts.
    while (true) {
      const ip = yield* Effect.promise(tailnetIP)
      if (!ip) {
        yield* Effect.sleep('10 seconds')
        continue
      }
      yield* Effect.gen(function*() {
        yield* listen(ip)
        do { yield* Effect.sleep('10 seconds') } while ((yield* Effect.promise(tailnetIP)) === ip)
      }).pipe(Effect.scoped, Effect.catch(error => Effect.gen(function*() {
        console.error('Tailnet listener failed', error.message)
        yield* Effect.sleep('10 seconds')
      })))
    }
  })
}
