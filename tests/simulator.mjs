// Everything except the simulator is disposable, including the PLC and PDS.
import assert from 'node:assert/strict'
import {execFileSync, spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {chmodSync, copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync, unlinkSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {createInterface} from 'node:readline'
import {buildSpeechHost, speechServer} from '../mac/simulator.ts'

const simulator = process.argv[2]
if (!simulator) throw new Error('Run node tests/simulator.mjs <simulator UDID>')
const destination = ['-destination', 'platform=iOS Simulator,id=' + simulator]
const derived = resolve('.build/DD')
const products = derived + '/Build/Products'
execFileSync('xcodebuild', ['-quiet', '-scheme', 'LatentMemory', '-project', 'LatentMemory.xcodeproj',
  ...destination, '-derivedDataPath', derived, 'build-for-testing'], {stdio: 'inherit'})
const source = readdirSync(products).find(name => /^LatentMemory_iphonesimulator.*\.xctestrun$/.test(name))
const plan = products + '/RoundTrip-' + process.pid + '.xctestrun'
const token = randomBytes(32).toString('base64url')
const prompt = [
  'A concert goes on sale at noon. Ten thousand people open the same seating chart at once.',
  'Two of them tap the last available seat within milliseconds of each other.',
  'Walk me through the reservation, payment, and confirmation steps. Where would you store the source of truth?',
  'What happens if the bank accepts the payment but your server times out, the hold expires,',
  'and the customer retries from a second device? Explain which operations must be consistent',
  'and which can tolerate a delay.',
].join(' ')
// Differentiate every paragraph so that truncation, duplication, and reordering all fail.
const answer = Array.from({length: 30}, (_, i) =>
  `Request ${i + 1} — if the seat is still available, I’ll reserve it in one transaction. ` +
  'A retry must return the same reservation.').join('\n\n')

buildSpeechHost()
const home = mkdtempSync(tmpdir() + '/lm-sim-')
const speech = speechServer(token)
const pds = spawn(process.execPath, ['tests/at-pds/serve.ts'], {
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {...process.env, LM_TEST_PDS_PORT: '0', LM_TEST_PDS_OAUTH: '1'},
})
try {
  const lines = createInterface({input: pds.stdout})
  const {value: credentials} = await lines[Symbol.asyncIterator]().next()
  assert.ok(credentials, 'Install the reference PDS first with npm ci --prefix tests/at-pds')
  const fixture = JSON.parse(readFileSync(credentials, 'utf8'))
  assert.match(fixture.service, /^http:\/\/127\.0\.0\.1:\d+$/)
  const command = (...args) => JSON.parse(execFileSync('./lm', args, {
    env: {...process.env, LM_AT_HOME: home, LM_AT_FIXTURE: credentials}, encoding: 'utf8',
  }))
  command('setup')
  const hint = 'Read **both** requests.'
  const reference = 'Serialize.\n\n```mermaid\nflowchart LR\n A --> B\n```'
  command('add', '--notebook', 'Selected', '--prompt', prompt, '--context', 'Test only', '--hint', hint, '--answer', reference)
  command('ask', '--thread-id', 'recorder', '--notebook', 'Other', '--prompt', 'What should I do with a “maybe”?',
    '--quote', 'Keep building the recorder.', '--reason', 'Should I take notes or start building?')
  speech.listen(0, '127.0.0.1')
  await once(speech, 'listening')
  copyFileSync(products + '/' + source, plan)
  chmodSync(plan, 0o600)
  // Pass disposable credentials on stdin, never in shell arguments.
  execFileSync('python3', ['-c', [
    'import json, sys, plistlib',
    'path = sys.argv[1]',
    'with open(path,"rb") as f: plan = plistlib.load(f)',
    'plan["DeviceTests"].setdefault("EnvironmentVariables",{}).update(json.load(sys.stdin))',
    'with open(path,"wb") as f: plistlib.dump(plan,f)',
  ].join('\n'), plan], {input: JSON.stringify({
    LM_FIXTURE_URL: 'http://127.0.0.1:' + speech.address().port,
    LM_FIXTURE_TOKEN: token, LM_FIXTURE_PROMPT: prompt, LM_FIXTURE_ANSWER: answer,
    LM_AT_FIXTURE_JSON: JSON.stringify(fixture),
    LM_AT_DISCOVERY: process.env.LM_AT_DISCOVERY || "0",
  })})
  const test = spawn('xcodebuild', ['test-without-building', '-xctestrun', plan,
    '-parallel-testing-enabled', 'NO', ...destination], {stdio: 'inherit'})
  assert.equal((await once(test, 'exit'))[0], 0, 'Simulator tests failed')
  const attempts = command('review', '--pending')
  const replies = command('review', '--pending', '--thread-id', 'recorder')
  assert.equal(attempts.length, 1)
  assert.equal(replies.length, 1)
  assert.equal(attempts[0].prompt, prompt)
  assert.equal(attempts[0].transcript, answer)
  assert.equal(attempts[0].hint, hint)
  assert.equal(attempts[0].answer, reference)
  assert.equal(attempts[0].context, 'Test only')
  assert.equal(replies[0].sessionId, attempts[0].sessionId)
  assert.equal(replies[0].transcript, 'Take notes. Wait before building.')
  command('mark-read', '--thread-id', 'recorder', '--attempt-id', replies[0].id)
  command('assess', '--attempt-id', attempts[0].id, '--feedback', 'Good explanation of retries.')
  assert.deepEqual(command('review', '--pending', '--thread-id', 'recorder'), [])
  assert.deepEqual(command('review', '--pending'), [])
  assert.deepEqual(readdirSync(home), [], 'The agent should not write library files on this Mac')
  const publicRepo = await fetch(fixture.service + '/xrpc/com.atproto.repo.listRecords?' +
    new URLSearchParams({repo: fixture.did, collection: 'app.latentmemory.entry'}))
  assert.deepEqual((await publicRepo.json()).records, [])
  console.log('PASS  CLI → personal Space → iOS → one atomic walk → CLI review and receipts. Public collection empty.')
} finally {
  try { unlinkSync(plan) } catch {}
  pds.kill()
  speech.close()
  rmSync(home, {recursive: true, force: true})
}
