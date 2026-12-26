import assert from 'node:assert/strict'
import test from 'node:test'
import {NodeServices} from '@effect/platform-node'
import {ByteSize, Effect} from 'effect'
import {runCommand} from './command.ts'

test('subprocesses enforce the byte limit and require a clean exit even after valid output', async () => {
  const run = (source: string) => runCommand(process.execPath, ['-e', source], {limit: ByteSize.bytes(4)}).pipe(
    Effect.provide(NodeServices.layer), Effect.runPromise,
  )
  assert.equal(await run("process.stdout.write('🌙')"), '🌙')
  await assert.rejects(run("process.stdout.write('🌙!')"), /too large/)
  await assert.rejects(run("console.log('{}'); process.exitCode = 7"), /status 7/)
})

test('a timeout interrupts a running child', {timeout: 5000}, async () => {
  const wait = runCommand(process.execPath, ['-e', 'setInterval(() => {}, 1000)']).pipe(
    Effect.timeout('100 millis'), Effect.provide(NodeServices.layer),
  )
  await assert.rejects(Effect.runPromise(wait), {_tag: 'TimeoutError'})
})
