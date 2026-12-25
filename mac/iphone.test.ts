import test from 'node:test'
import assert from 'node:assert/strict'
import {chooseDevice, chooseBundle} from './iphone.ts'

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

test('upgrades retain the existing app ID, new users get an ID scoped to their team', () => {
  const original = 'dev.texoport.latentmemory'
  assert.equal(chooseBundle('TEAM', [original]), original)
  assert.equal(chooseBundle('TEAM', []), 'app.latentmemory.tteam')
  assert.equal(chooseBundle('TEAM', [], 'example.app'), 'example.app')
})
