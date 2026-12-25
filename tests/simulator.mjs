// Run with a simulator UDID. No personal notebooks or credentials are used.
import assert from 'node:assert/strict'
import {execFile, execFileSync, spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {copyFileSync, mkdtempSync, readdirSync, rmSync, unlinkSync} from 'node:fs'
import {resolve} from 'node:path'
import {promisify} from 'node:util'
import {tmpdir} from 'node:os'
import {openStore} from '../mac/store.ts'
import {buildSpeechHost, simulatorSpeech} from '../mac/simulator.ts'
import {syncServer, tailnetIP} from '../mac/sync.ts'

const simulator = process.argv[2]
if (!simulator) throw new Error('Run node tests/simulator.ts <simulator UDID>')
const destination = ['-destination', 'platform=iOS Simulator,id=' + simulator]
const derived = resolve('.build/DD')
const products = derived + '/Build/Products'
execFileSync('xcodebuild', ['-scheme', 'LatentMemory', '-project', 'LatentMemory.xcodeproj',
  ...destination, '-derivedDataPath', derived, 'build-for-testing'], {stdio: 'inherit'})

const source = readdirSync(products).find(name => /^LatentMemory_iphonesimulator.*\.xctestrun$/.test(name))
const plan = products + '/RoundTrip-' + process.pid + '.xctestrun'
copyFileSync(products + '/' + source, plan)
const token = randomBytes(32).toString('base64url')
const home = mkdtempSync(tmpdir() + '/lm-simulator-')
const store = openStore(home + '/memory.sqlite')
store.library.setup(home + '/Library', true)
store.add({notebook: 'Selected', prompt: 'Tell me what changed.', context: 'Test only'})
store.add({notebook: 'Other', prompt: 'Leave this one on the Mac.'})
buildSpeechHost()
const server = syncServer(store, token, simulatorSpeech)
const tail = syncServer(store, token)
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const url = 'http://127.0.0.1:' + port
  const ip = await tailnetIP()
  let terminal
  if (ip) {
    tail.listen(port, ip)
    await once(tail, 'listening')
    terminal = (await promisify(execFile)('./lm', ['pair', '--terminal'], {
      env: {...process.env, LM_HOME: home, LM_PORT: String(port)},
    })).stdout
  } else {
    terminal = execFileSync('swift', ['mac/Pair.swift', '--terminal'], {input: store.pairing.invite(url).link})
  }
  const qr = execFileSync('swift', ['tests/terminal-qr.swift'], {input: terminal}).toString('base64')
  console.log('Testing terminal QR over ' + (ip ? 'the Mac’s Tailscale address' : 'loopback'))
  for (const [name, value] of Object.entries({LM_FIXTURE_URL: url, LM_FIXTURE_TOKEN: token, LM_FIXTURE_QR: qr})) {
    execFileSync('plutil', ['-insert', 'DeviceTests.EnvironmentVariables.' + name, '-string', value, plan])
  }
  execFileSync('plutil', ['-insert', 'WalkTests.EnvironmentVariables.LM_FIXTURE_LINK', '-string',
    store.pairing.invite(url).link, plan])
  const test = spawn('xcodebuild', ['test-without-building', '-xctestrun', plan,
    '-parallel-testing-enabled', 'NO', ...destination], {stdio: 'inherit'})
  const [exitCode] = await once(test, 'exit')
  assert.equal(exitCode, 0, 'Xcode tests did not pass')
  const attempts = store.review({pending: true})
  assert.equal(attempts.length, 1)
  assert.equal(attempts[0].transcript, 'This came from Simulator.')
  assert.equal(attempts[0].notebook, 'Selected')
  assert.equal(store.pairing.list().length, 2)
  assert.ok(store.pairing.list().every(device => device.lastSeen))
  assert.equal(readdirSync(home + '/Library/attempts').length, 1)
  console.log('PASS  Terminal QR, URL handoff, Keychain, selective sync, restart, one portable answer')
} finally {
  unlinkSync(plan)
  tail.close()
  server.close()
  store.close()
  rmSync(home, {recursive: true, force: true})
}
