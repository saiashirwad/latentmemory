import {spawnSync} from 'node:child_process'
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseDevice, bundleId} from './iphone.ts'

test('iPhone install ignores simulators and disconnected devices, requires an explicit choice on ambiguity', () => {
  const phone = (udid: string, reality = 'physical', tunnelState = 'connected') => ({
    hardwareProperties: {udid, deviceType: 'iPhone', reality}, connectionProperties: {tunnelState},
  })
  const devices = [phone('sim', 'simulated'), phone('closed', 'physical', 'unavailable')]
  assert.throws(() => chooseDevice(devices))
  devices.push(phone('first'))
  assert.equal(chooseDevice(devices), 'first')
  devices.push(phone('second'))
  assert.throws(() => chooseDevice(devices))
  assert.equal(chooseDevice(devices, 'second'), 'second')
  assert.throws(() => chooseDevice(devices, 'closed'))
})

test('updates retain the installed Space app identity', () => {
  assert.equal(bundleId, 'dev.texoport.latentmemory.space')
})

test('a failed build stops installation and launch', t => {
  const bin = mkdtempSync(join(tmpdir(), 'lm-iphone-'))
  t.after(() => rmSync(bin, {recursive: true, force: true}))
  const device = {
    hardwareProperties: {deviceType: 'iPhone', reality: 'physical', udid: 'test-phone'},
    connectionProperties: {tunnelState: 'connected'},
  }
  writeFileSync(join(bin, 'xcrun'), `#!/bin/sh
echo "$*" >> "$LOG"
echo '${JSON.stringify({result: {devices: [device]}})}'
`, {mode: 0o700})
  writeFileSync(join(bin, 'xcodebuild'), '#!/bin/sh\necho build >> "$LOG"\nexit 7\n', {mode: 0o700})
  const log = join(bin, 'log')
  const result = spawnSync(process.execPath, [join(import.meta.dirname, 'lm.ts'), 'iphone', '--team', 'A123456789'], {
    encoding: 'utf8', env: {...process.env, PATH: bin, LOG: log},
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Could not install/)
  const steps = readFileSync(log, 'utf8').trim().split('\n')
  assert.match(steps[0], /^devicectl list devices /)
  assert.deepEqual(steps.slice(1), ['build'])
})
