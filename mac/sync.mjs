import {execFile} from 'node:child_process'
import {randomBytes, timingSafeEqual} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {createServer} from 'node:http'
import {isIPv4} from 'node:net'
import {networkInterfaces} from 'node:os'
import {join} from 'node:path'
import {promisify} from 'node:util'
import {InputError} from './store.mjs'

export function pairingToken(home) {
  const path = join(home, 'token')
  try {
    writeFileSync(path, randomBytes(32).toString('base64url'), {flag: 'wx', mode: 0o600})
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
  const token = readFileSync(path, 'utf8').trim()
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) throw new Error('Invalid pairing token file')
  return token
}

async function readAttempt(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new InputError('Expected application/json', 415)
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    if (bytes > 4 * 1024 * 1024) throw new InputError('Attempt exceeds 4 MiB', 413)
    chunks.push(chunk)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(Buffer.concat(chunks)))
  } catch {
    throw new InputError('Invalid JSON')
  }
}

export function syncServer(store, token, speech = null) {
  const secret = Buffer.from('Bearer ' + token)
  return createServer({requestTimeout: 30000}, async (req, res) => {
    const respond = (code, obj) => {
      res.writeHead(code, {'Content-Type': 'application/json', 'Cache-Control': 'no-store'})
      res.end(JSON.stringify(obj))
    }
    const auth = Buffer.from(req.headers.authorization ?? '')
    if (auth.length !== secret.length || !timingSafeEqual(auth, secret)) {
      return respond(401, {error: 'Pairing token required'})
    }
    try {
      const url = new URL(req.url, 'http://localhost')
      switch (`${req.method} ${url.pathname}`) {
        case 'GET /v1/notebooks':
          return respond(200, {notebooks: store.notebooks()})
        case 'GET /v1/cards': {
          const notebook = url.searchParams.get('notebook')
          if (!notebook) throw new InputError('Choose a notebook')
          return respond(200, {cards: store.find({notebook})})
        }
        case 'POST /v1/simulator/speech':
          if (!speech) return respond(404, {error: 'Unknown endpoint'})
          return respond(200, await speech(req))
        case 'POST /v1/attempts':
          return respond(200, store.accept(await readAttempt(req)))
        default:
          return respond(404, {error: 'Unknown endpoint'})
      }
    } catch (error) {
      if (error instanceof InputError) return respond(error.status, {error: error.message})
      console.error('Sync failed', error.code ?? error.name)
      respond(500, {error: 'Could not complete sync'})
    }
  })
}

// A stopped Tailscale client can still report a cached address. Require a running
// client and an assigned local Tailscale IPv4. Never bind to all interfaces.
export function activeIP(status, interfaces) {
  if (status.BackendState !== 'Running') return
  const assigned = Object.values(interfaces).flat().map(i => i.address)
  return status.TailscaleIPs?.find(ip =>
    isIPv4(ip) && ip.startsWith('100.') && Number(ip.split('.')[1]) >= 64 &&
    Number(ip.split('.')[1]) <= 127 && assigned.includes(ip))
}

export async function tailnetIP() {
  const interfaces = networkInterfaces()
  if (!Object.values(interfaces).flat().some(i => i.address.startsWith('100.'))) return
  try {
    const {stdout} = await promisify(execFile)('tailscale', ['status', '--json'], {
      timeout: 5000, maxBuffer: 8 * 1024 * 1024,
    })
    return activeIP(JSON.parse(stdout), interfaces)
  } catch {
    return undefined
  }
}

export function serve(store, token, port, tailscale, speech = null) {
  const start = host => syncServer(store, token, host === '127.0.0.1' ? speech : null).listen(port, host, () => {
    console.error(`Latent Memory on http://${host}:${port}`)
  })
  start('127.0.0.1').on('error', error => {
    console.error('Loopback listener failed', error.message)
    process.exit(1)
  })
  if (!tailscale) return

  // Follow disconnects, delays at login and changes of tailnet address.
  let listener
  async function refresh() {
    const ip = await tailnetIP()
    if (listener && listener.address()?.address !== ip) {
      listener.close()
      listener.closeAllConnections()
      listener = undefined
    }
    if (ip && !listener) {
      listener = start(ip).on('error', error => {
        console.error('Tailnet listener failed', error.message)
        listener = undefined
      })
    }
    setTimeout(refresh, 30000).unref()
  }
  refresh()
}
