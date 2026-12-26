// Shared by the browser, CLI and iOS integration tests. Only the child needs
// the reference PDS packages installed. Give each run its own port and account.
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {readFile, stat} from 'node:fs/promises'
import {join} from 'node:path'
import {createInterface} from 'node:readline'

export async function startPds(oauth = true) {
  const server = spawn(process.execPath, [join(import.meta.dirname, 'serve.ts')], {
    env: {...process.env, LM_TEST_PDS_PORT: '0', LM_TEST_PDS_OAUTH: oauth ? '1' : '0'},
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const exited = once(server, 'exit')
  async function stop() {
    server.kill('SIGTERM')
    const [code] = await exited
    assert.equal(code, 0, 'The disposable PDS exited unsuccessfully')
  }
  try {
    const lines = createInterface({input: server.stdout})
    const {value: file} = await lines[Symbol.asyncIterator]().next()
    assert.ok(file, 'Install the reference PDS with npm ci --prefix tests/at-pds')
    assert.equal((await stat(file)).mode & 0o777, 0o600)
    const credentials = JSON.parse(await readFile(file, 'utf8'))
    assert.match(credentials.service, /^http:\/\/127\.0\.0\.1:\d+$/)
    return {
      file, credentials,
      async [Symbol.asyncDispose]() {
        await stop()
        await assert.rejects(stat(file), {code: 'ENOENT'})
      },
    }
  } catch (error) {
    server.kill('SIGTERM')
    await exited
    throw error
  }
}
