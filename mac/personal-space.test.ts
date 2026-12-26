// Runnable second app. All endpoints, consent and account data stay on
// loopback. This never opens the user's browser or their Latent Memory Space.
import assert from 'node:assert/strict'
import {existsSync, mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {Effect} from 'effect'
import {startPds} from '../tests/at-pds/fixture.ts'
import {personalOAuth} from './personal-oauth.ts'
import {personalSpace, spaceScope} from './personal-space.ts'

const pds = new URL('../tests/at-pds/', import.meta.url)
const notes = {spaceType: 'test.local.journal', skey: 'mine', collection: 'test.local.note'}

test('a second app provisions, edits, pages, deletes and reopens its own Space', {
  skip: !existsSync(new URL('node_modules/', pds)) && 'Install tests/at-pds to run the reference app.',
  timeout: 30_000,
}, async t => {
  await using server = await startPds()
  const {did, plcDirectoryUrl, consentURL, identifier} = server.credentials
  const home = mkdtempSync(join(tmpdir(), 'personal-notes-'))
  t.after(() => rmSync(home, {force: true, recursive: true}))
  const scope = spaceScope(notes, ['read_self', 'create', 'update', 'delete'], true)
  const open = () => personalOAuth({home, scope, port: 48139}, {
    allowHttp: true, plcDirectoryUrl, handleResolver: {resolve: async () => did},
  })
  const run = Effect.runPromise
  {
    await using auth = open()
    const session = await auth.login(identifier, async url => {
      const response = await fetch(consentURL, {method: 'POST', body: JSON.stringify({url}), redirect: 'error'})
      assert.equal(response.status, 200)
      const {redirect} = await response.json()
      assert.equal(new URL(redirect).origin, 'http://127.0.0.1:48139')
      await fetch(redirect, {redirect: 'error'})
    })
    const journal = personalSpace(session, notes)
    await run(journal.open(true))
    await run(journal.create('a', {text: 'Museum on Saturday'}))
    await run(journal.create('b', {text: 'Borrow a bicycle'}))
    await run(journal.put('a', {text: 'Museum on Sunday'}))
    assert.equal((await run(journal.list(1))).length, 2)
    assert.equal((await run(journal.get('a'))).text, 'Museum on Sunday')
    await run(journal.remove('b'))
  }
  await using auth = open()
  const journal = personalSpace(await auth.restore(did), notes)
  assert.deepEqual((await run(journal.list())).map(row => row.rkey), ['a'])
  await auth.logout()
  await assert.rejects(auth.restore(), /Sign in first/)
})
