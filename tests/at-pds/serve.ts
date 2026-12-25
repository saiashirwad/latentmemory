import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createServer as createSocket, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { json } from 'node:stream/consumers'
import { assureValidCreationOp, def, formatDidDoc, type DidDocument } from '@did-plc/lib'
import { approve } from './consent.ts'

process.env.LOG_ENABLED = '0'
const { PDS } = await import('@atproto/pds')
const host = '127.0.0.1'
const port = Number(process.env.LM_TEST_PDS_PORT ?? 25836)
const secret = () => randomBytes(32).toString('hex')

type Consent = { path: string, authorize?: (url: string) => Promise<{ redirect: string }> }

// Keep these identities off the public PLC directory. Only genesis and lookup
// are needed. The PDS still signs its DID operation and creates the repository.
function createDirectory(consent?: Consent) {
  const docs = new Map<string, DidDocument>()
  return createServer(async (req, res) => {
    try {
      if (consent?.authorize && req.method === 'POST' && req.url === consent.path) {
        const { url } = await json(req) as { url: string }
        const result = await consent.authorize(url)
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
        res.end(JSON.stringify(result))
        return
      }
      const did = decodeURIComponent(req.url!.slice(1))
      if (req.method === 'POST' && !docs.has(did)) {
        const data = await assureValidCreationOp(did, def.operation.parse(await json(req)))
        docs.set(did, formatDidDoc(data))
        res.writeHead(200).end()
      } else if (req.method === 'GET' && docs.has(did)) {
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify(docs.get(did)))
      } else {
        res.writeHead(404).end()
      }
    } catch {
      res.writeHead(400).end()
    }
  })
}

async function main() {
  const dir = await mkdtemp(join(tmpdir(), 'lm-pds-'))
  try {
    const consent: Consent | undefined = process.env.LM_TEST_PDS_OAUTH === '1'
      ? { path: '/' + secret() + '/consent' }
      : undefined
    await using directory = createDirectory(consent).listen(0, host)
    await once(directory, 'listening')
    const plcPort = (directory.address() as AddressInfo).port
    const plcDirectoryUrl = 'http://' + host + ':' + plcPort

    // Hand a loopback socket to the PDS. The default would bind all interfaces.
    await using socket = createSocket().listen(port, host)
    await once(socket, 'listening')
    const pdsPort = (socket.address() as AddressInfo).port
    const service = 'http://' + host + ':' + pdsPort
    await using pds = await PDS.fromEnv({
      port: pdsPort,
      hostname: 'localhost',
      devMode: true,
      dataDirectory: dir,
      blobstoreDiskLocation: join(dir, 'blobs'),
      didPlcUrl: plcDirectoryUrl,
      enableDidDocWithSession: true,
      inviteRequired: false,
      crawlers: [],
      dpopSecret: secret(),
      jwtSecret: secret(),
      adminPassword: secret(),
      plcRotationKeyK256PrivateKeyHex: secret(),
    })
    await pds.start({ socket })

    const identifier = 'walker.test'
    const password = randomBytes(24).toString('hex')
    const response = await fetch(service + '/xrpc/com.atproto.server.createAccount', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ handle: identifier, password, email: 'walker@example.org' }),
    })
    if (!response.ok) throw new Error('Account creation failed ' + await response.text())
    const { did } = await response.json()
    const consentURL = consent && plcDirectoryUrl + consent.path
    if (consent) {
      consent.authorize = url => approve({ port: pdsPort, identifier, password, did }, url)
    }
    const path = join(dir, 'credentials.json')
    const credentials = { service, identifier, password, did, plcDirectoryUrl, consentURL }
    await writeFile(path, JSON.stringify(credentials), { mode: 0o600 })
    console.log(path)
    await Promise.race([once(process, 'SIGTERM'), once(process, 'SIGINT')])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

await main()
