// Run with a simulator UDID. No personal notebooks or credentials are used.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {copyFileSync, readdirSync, unlinkSync} from 'node:fs'
import {resolve} from 'node:path'
import {openStore} from '../mac/store.mjs'
import {buildSpeechHost, simulatorSpeech} from '../mac/simulator.mjs'
import {syncServer} from '../mac/sync.mjs'

const simulator = process.argv[2]
if (!simulator) throw new Error('Run node tests/simulator.mjs <simulator UDID>')
const destination = ['-destination', 'platform=iOS Simulator,id=' + simulator]
const derived = resolve('.build/DD')
const products = derived + '/Build/Products'
execFileSync('xcodebuild', ['-scheme', 'LatentMemory', '-project', 'LatentMemory.xcodeproj',
  ...destination, '-derivedDataPath', derived, 'build-for-testing'], {stdio: 'inherit'})

const source = readdirSync(products).find(name => /^LatentMemory_iphonesimulator.*\.xctestrun$/.test(name))
const plan = products + '/RoundTrip-' + process.pid + '.xctestrun'
copyFileSync(products + '/' + source, plan)
const token = randomBytes(32).toString('base64url')
const store = openStore(':memory:')
store.add({notebook: 'Selected', prompt: 'Tell me what changed.', context: 'Test only'})
store.add({notebook: 'Other', prompt: 'Leave this one on the Mac.'})
buildSpeechHost()
const server = syncServer(store, token, simulatorSpeech)
try {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  for (const [name, value] of Object.entries({LM_FIXTURE_URL: url, LM_FIXTURE_TOKEN: token})) {
    execFileSync('plutil', ['-insert', 'DeviceTests.EnvironmentVariables.' + name, '-string', value, plan])
  }
  const test = spawn('xcodebuild', ['test-without-building', '-xctestrun', plan,
    '-parallel-testing-enabled', 'NO', ...destination], {stdio: 'inherit'})
  const [exitCode] = await once(test, 'exit')
  assert.equal(exitCode, 0, 'Xcode tests did not pass')
  const attempts = store.review({pending: true})
  assert.equal(attempts.length, 1)
  assert.equal(attempts[0].transcript, 'This came from Simulator.')
  assert.equal(attempts[0].notebook, 'Selected')
  console.log('PASS  Keychain, selected download, restart, one Mac answer after two upload calls')
} finally {
  unlinkSync(plan)
  server.close()
  store.close()
}
