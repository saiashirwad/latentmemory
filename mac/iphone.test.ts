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

test('a Spaces install never targets the local-first app', () => {
  assert.equal(bundleId, 'dev.texoport.latentmemory.space')
})
