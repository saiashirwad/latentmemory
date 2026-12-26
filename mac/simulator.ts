import {createServer, type IncomingMessage} from 'node:http'
import {execFile, execFileSync} from 'node:child_process'
import {randomBytes, timingSafeEqual} from 'node:crypto'
import {mkdirSync, writeFileSync} from 'node:fs'
import {mkdtemp, open, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {dirname, join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {promisify} from 'node:util'
import {InputError} from './records.ts'

const root = fileURLToPath(new URL('../', import.meta.url))
const executable = join(root, '.build/simulator-speech')

export function buildSpeechHost() {
  mkdirSync(dirname(executable), {recursive: true})
  execFileSync('xcrun', ['--sdk', 'macosx', 'swiftc', '-swift-version', '5',
    '-target', 'arm64-apple-macosx26.0', 'ios/Speech/HexSpeech.swift',
    'mac/SpeechHost.swift', '-o', executable], {cwd: root, stdio: 'inherit'})
}

// A simulator runs on this same
// Mac. No filenames, commands, or remote service URLs come from the caller.
async function simulatorSpeech(req: IncomingMessage) {
  if (req.socket.localAddress !== '127.0.0.1' || req.socket.remoteAddress !== '127.0.0.1') {
    throw new InputError('Not found', 404)
  }
  if (req.headers['content-type'] !== 'audio/x-caf') throw new InputError('Expected a CAF file', 415)
  const directory = await mkdtemp(join(tmpdir(), 'latent-sim-'))
  const audio = join(directory, 'answer.caf')
  try {
    const file = await open(audio, 'wx', 0o600)
    try {
      let bytes = 0
      for await (const chunk of req) {
        bytes += chunk.length
        if (bytes > 128 * 1024 * 1024) throw new InputError('Recording exceeds 128 MiB', 413)
        await file.writeFile(chunk)
      }
    } finally { await file.close() }
    try {
      const {stdout} = await promisify(execFile)(executable, [audio], {timeout: 300000})
      return {transcript: stdout}
    } catch {
      throw new InputError('The Mac could not transcribe this recording.', 422)
    }
  } finally {
    await rm(directory, {recursive: true, force: true})
  }
}

// Test-only host for Simulator builds. No access to accounts or Space records.
export function speechServer(token: string) {
  const expected = Buffer.from('Bearer ' + token)
  return createServer(async (req, res) => {
    const received = Buffer.from(req.headers.authorization ?? '')
    if (req.method !== 'POST' || req.url !== '/v1/simulator/speech' ||
      received.length !== expected.length || !timingSafeEqual(received, expected)) {
      res.writeHead(404).end()
      return
    }
    try {
      const result = await simulatorSpeech(req)
      res.writeHead(200, {'Content-Type': 'application/json'}).end(JSON.stringify(result))
    } catch (error) {
      res.writeHead(error instanceof InputError ? error.status : 500).end()
    }
  })
}

if (import.meta.main) {
  buildSpeechHost()
  const token = randomBytes(32).toString('base64url')
  const host = speechServer(token)
  host.listen(0, '127.0.0.1', () => {
    const address = host.address()
    if (!address || typeof address === 'string') throw new Error('No loopback listener')
    const server = 'http://127.0.0.1:' + address.port
    writeFileSync(process.argv[2], JSON.stringify({server, token}), {flag: 'wx', mode: 0o600})
    setTimeout(() => host.close(), 3_600_000).unref()
  })
}
