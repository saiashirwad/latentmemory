import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdtempDisposableSync, readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {build} from 'astro'
import {chromium} from 'playwright-core'
import {startPds} from '../tests/at-pds/fixture.ts'
import {webClient} from './clients.ts'

// Exercise the actual browser SDK, DPoP, consent, signed requests and IDB.
// Only this test bundle can use insecure loopback hosts or synthetic identities.
const origin = 'http://127.0.0.1:45543'
await using pds = await startPds()
using site = mkdtempDisposableSync(resolve(tmpdir(), 'lm-test-'))
assert.deepEqual(JSON.parse(readFileSync('site/client-metadata.json', 'utf8')), webClient)
const browser = await chromium.launch({channel: 'chrome'})
try {
  const {did, service, plcDirectoryUrl, consentURL} = pds.credentials
  const auth = 'http://localhost:' + new URL(service).port
  await build({
    outDir: site.path,
    logLevel: 'error',
    vite: {
      resolve: {alias: {'@oauth': resolve('tests/oauth.ts')}},
      define: {__TEST_ACCOUNT__: JSON.stringify({did, plcDirectoryUrl})},
    },
  })
  const context = await browser.newContext({viewport: {width: 390, height: 844}})
  let page = await context.newPage()
  context.setDefaultTimeout(10_000)
  const errors: string[] = []
  context.on('weberror', event => errors.push(event.error().name))
  const headers = Object.fromEntries(readFileSync(resolve(site.path, '_headers'),'utf8').split('\n/')[0].split('\n').slice(1)
    .map(line => line.replace('connect-src https:', 'connect-src https://bsky.social http://localhost:* http://127.0.0.1:*').trim().split(/: (.*)/).slice(0, 2)))
  const provider = Promise.withResolvers<void>()
  let logins = 0
  let bluesky = false
  let creates = 0
  let pages = 0
  let checks = 0
  let writes = 0
  let lostReply = false
  let hold: Promise<void> | undefined
  let denied = false
  let offline = false
  let changed = false
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) {
      return route.fulfill({path: resolve(site.path, url.pathname.slice(1) || 'index.html'), headers})
    }
    if (url.origin === auth && url.pathname === '/oauth/authorize') {
      await provider.promise
      ++logins
      const response = await fetch(consentURL, {method:'POST', body: JSON.stringify({url: url.href}), redirect:'error'})
      assert.ok(response.ok, 'Disposable consent failed')
      const {redirect} = await response.json()
      assert.equal(new URL(redirect).origin, origin)
      return route.fulfill({status:302, headers:{location:redirect}})
    }
    if (url.origin === 'https://bsky.social') {
      bluesky = true
      return route.abort('failed')
    }
    if (url.origin === plcDirectoryUrl) {
      const response = await route.fetch()
      return route.fulfill({response, headers:{'access-control-allow-origin':'*', 'content-type':'application/json'}})
    }
    if (url.origin === auth) {
      if (url.pathname.endsWith('createSpace') && route.request().method() === 'POST') ++creates
      if (url.pathname.endsWith('getSpace') && denied) {
        return route.fulfill({json: {space: 'unexpected', policy: {}}, headers: {'access-control-allow-origin':'*'}})
      }
      if (url.pathname.endsWith('listRecords')) {
        if (offline) return route.abort('failed')
        if (url.searchParams.get('excludeValues') === 'true') checks++
        else pages++
        await hold
      }
      // The issuer advertises localhost but the disposable PDS only binds IPv4.
      const response = await route.fetch({
        url: service + url.pathname + url.search,
        headers: {...route.request().headers(), host: url.host}, maxRedirects: 0,
      })
      if (changed && url.pathname.endsWith('listRecords') && response.ok()) {
        const data = await response.json()
        for (const record of data.records) if (record.rkey.startsWith('cards-')) record.cid = 'new-revision'
        return route.fulfill({response, json: data})
      }
      if (url.pathname.endsWith('createRecord') && route.request().method() === 'POST') {
        writes++
        if (lostReply && response.ok()) {
          lostReply = false
          return route.abort('failed')
        }
      }
      return route.fulfill({response})
    }
    throw new Error('Unexpected origin ' + url.origin)
  })
  const click = (id: string) => page.locator('#'+id).click()
  const cli = (...args: string[]) => JSON.parse(execFileSync('../lm', args, {
    env: {...process.env, LM_AT_FIXTURE: pds.file}, encoding: 'utf8',
  }))
  const ready = () => page.locator('#refresh:enabled').waitFor()
  const reopen = async () => {
    await page.close()
    page = await context.newPage()
    await page.goto(origin)
    await ready()
  }
  const walks = () => page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.startsWith('lm:walk:')).map(([,value]) => JSON.parse(value)))
  const localQuestions = () => page.evaluate(() => Object.entries(localStorage)
    .filter(([key]) => key.startsWith('lm:questions:')).map(([,value]) => value).join(''))
  const heading = async () => {
    await page.locator('#heading').waitFor()
    return page.locator('#heading').innerText()
  }
  try {
    await page.goto(origin)
    await page.locator('#sign-in:enabled').waitFor()
    if (process.env.LM_TEST_SHOTS) {
      for (const [width, height] of [[1360, 830], [390, 844], [320, 568]]) {
        await page.setViewportSize({width, height})
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflows at ' + width)
        await page.screenshot({path: resolve(process.env.LM_TEST_SHOTS, 'welcome-' + width + '.png')})
      }
      await page.setViewportSize({width: 390, height: 844})
    }
    assert.ok(await page.locator('#handle').isHidden())
    await click('tab-back')
    await page.getByRole('heading', {name: 'Can you still explain it?'}).waitFor()
    await page.keyboard.press('ArrowRight')
    await page.getByRole('heading', {name: 'Your agent prompts you.'}).waitFor()
    await page.getByRole('button', {name: 'Switch to night'}).click()
    await page.getByRole('button', {name: 'Switch to day'}).click()
    await click('sign-in')
    await page.getByText('Couldn’t reach Bluesky. Please try again.').waitFor()
    assert.ok(bluesky)
    const handle = page.getByRole('textbox', {name: 'Or sign in with your handle'})
    await handle.fill('walker')
    await click('continue')
    assert.equal(await handle.evaluate(el => (el as HTMLInputElement).validity.customError), true)
    await handle.fill('missing.test')
    await click('continue')
    await page.getByText(/Couldn’t reach your provider/).waitFor()
    assert.equal(logins, 0)
    await handle.fill('@Walker.Test')
    const brand = page.locator('.brand')
    const beforeRedirect = await brand.boundingBox()
    await handle.press('Enter')
    await page.getByText('Signing in…', {exact: true}).waitFor()
    assert.equal(await page.locator('#signing-account').textContent(), '@walker.test')
    assert.deepEqual(await brand.boundingBox(), beforeRedirect)
    assert.ok(await page.locator('#help').isHidden())
    provider.resolve()
    assert.equal(await heading(), 'Set up your Space')
    assert.equal(page.url(), origin + '/')
    assert.equal(creates, 0)
    await click('action')
    await page.getByText('No questions yet').waitFor()
    assert.equal(creates, 1)
    const prompt = 'Why does the Moon seem to follow you when you walk?'
    cli('add', '--prompt', prompt, '--notebook', 'Everyday puzzles', '--context', 'private test criteria')
    await page.reload()
    await page.locator('#prompt').filter({hasText: prompt}).waitFor()
    await ready()
    assert.equal(logins, 1)
    assert.equal(creates, 1)
    assert.ok((await localQuestions()).includes(prompt))
    assert.ok(!(await localQuestions()).includes('private test criteria'))
    assert.ok(!(await page.locator('body').innerText()).includes('private test criteria'))
    const other = 'Is <strong> markup shown literally?'
    cli('ask', '--thread-id', 'web', '--prompt', other, '--notebook', 'Web test', '--quote', 'Original context', '--reason', 'Walk test')
    const stalled = Promise.withResolvers<void>()
    hold = stalled.promise
    const before = pages
    await page.reload()
    await page.locator('#prompt').filter({hasText: prompt}).waitFor({timeout: 2000})
    assert.equal(pages, before)
    const answer = 'My first thought…'
    await page.fill('#reply', answer)
    const position = () => page.locator('#reply').evaluate((field: HTMLTextAreaElement) => field.selectionStart)
    await page.locator('#reply').evaluate((field: HTMLTextAreaElement) => field.setSelectionRange(2, 2))
    hold = undefined
    stalled.resolve()
    await ready()
    assert.equal(pages, before + 1)
    assert.equal(await position(), 2)
    assert.equal(await page.inputValue('#reply'), answer)
    assert.equal(writes, 0)
    if (process.env.LM_TEST_SHOTS) {
      for (const [width,height] of [[1360,830],[390,844],[320,568]]) {
        await page.setViewportSize({width,height})
        await page.screenshot({path: resolve(process.env.LM_TEST_SHOTS, width + '.png'), fullPage:true})
      }
    }
    await page.setViewportSize({width: 1360, height: 830})
    const checked = checks
    await click('help')
    await page.locator('#details').getByRole('button', {name: 'Close'}).click()
    await click('refresh')
    await ready()
    assert.equal(checks, checked + 1)
    assert.equal(pages, before + 1)
    await page.reload()
    await ready()
    assert.equal(await page.inputValue('#reply'), answer)
    await click('browse')
    await page.getByText(other, {exact:true}).click()
    assert.equal(await page.locator('#prompt strong').count(), 0)
    await page.locator('#background summary').click()
    await page.getByText('Original context').waitFor()
    const longReply = 'I would begin by asking what changes if we are wrong.\n'.repeat(100)
    await page.fill('#reply',longReply)
    await click('previous')
    assert.equal(await page.inputValue('#reply'), answer)
    await click('next')
    assert.equal(await page.inputValue('#reply'), longReply)
    assert.equal(writes, 0)
    assert.ok(!(await localQuestions()).includes(answer))
    lostReply = true
    await click('finish')
    await ready()
    await page.getByText(/Waiting to sync/).waitFor()
    assert.equal((await walks())[0].drafts[1].transcript, longReply)
    await reopen()
    await page.getByText('2 answers saved to your Space.').waitFor()
    await ready()
    assert.equal(writes, 1)
    assert.deepEqual(await walks(), [])
    const [recall] = cli('review')
    const [deferred] = cli('review', '--thread-id', 'web')
    assert.equal(recall.transcript, answer)
    assert.equal(deferred.transcript, longReply)
    assert.equal(recall.sessionId, deferred.sessionId)
    assert.equal(await page.inputValue('#reply'), '')
    assert.ok(!(await localQuestions()).includes(other))
    assert.ok(!(await localQuestions()).includes(answer))
    assert.ok(!(await localQuestions()).includes('private test criteria'))
    await page.reload()
    await ready()
    assert.equal(await page.inputValue('#reply'), '')
    assert.equal(logins, 1)
    const extra = 'A second walk with a clean acknowledgement.'
    await page.fill('#reply', extra)
    await click('finish')
    await page.getByText('Answer saved to your Space.', {exact:true}).waitFor()
    await ready()
    assert.equal(writes, 2)
    assert.ok(cli('review').some((a: {transcript: string}) => a.transcript === extra))
    const afterWrites = pages
    await click('refresh')
    await ready()
    assert.equal(pages, afterWrites)

    offline = true
    await click('refresh')
    await page.getByText(/Showing saved questions/).waitFor()
    await ready()
    assert.equal(await page.locator('#prompt').textContent(), prompt)
    const unsent = 'Keep me with the original question.'
    await page.fill('#reply', unsent)
    offline = false
    const priorChecks = checks
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await ready()
    assert.equal(checks, priorChecks + 1)
    assert.equal(await page.inputValue('#reply'), unsent)
    changed = true
    await click('finish')
    await page.getByText(/This question changed or closed/).waitFor()
    await ready()
    assert.equal(writes, 2)
    assert.equal(await page.inputValue('#reply'), unsent)
    await page.fill('#reply', '')
    changed = false
    await click('refresh')
    await ready()
    offline = true
    for (const text of ['Offline answer one', 'Offline answer two']) {
      await page.fill('#reply', text)
      await click('finish')
      await ready()
      await page.getByText(/Waiting to sync/).waitFor()
    }
    assert.equal(writes, 2)
    await page.fill('#reply', 'Still thinking')
    await reopen()
    assert.equal((await walks()).length, 3)
    assert.equal(await page.inputValue('#reply'), 'Still thinking')
    offline = false
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    await ready()
    assert.equal(writes, 4)
    assert.equal((await walks()).length, 1)
    assert.equal(await page.inputValue('#reply'), 'Still thinking')
    const remote = cli('review', '--pending').map((a: {transcript: string}) => a.transcript)
    assert.equal(remote.length, 4)
    assert.ok(remote.includes('Offline answer one') && remote.includes('Offline answer two'))
    assert.ok(!remote.includes('Still thinking'))
    const second = await context.newPage()
    await second.goto(origin)
    await second.locator('#refresh:enabled').waitFor()
    assert.equal(await second.inputValue('#reply'), 'Still thinking')
    await page.fill('#reply', 'Latest draft')
    await second.fill('#reply', 'Earlier tab')
    await second.locator('#finish').click()
    await second.getByText(/Couldn’t save on this device/).waitFor()
    assert.equal((await walks())[0].drafts[0].transcript, 'Latest draft')
    assert.equal(writes, 4)
    await second.close()
    await page.fill('#reply', '')
    assert.deepEqual(await walks(), [])
    denied = true
    await click('refresh')
    await page.getByText('Couldn’t connect').waitFor()
    assert.equal(await localQuestions(), '')
    assert.equal(await page.locator('#prompt').textContent(), '')
    denied = false
    await click('action')
    await ready()
    assert.ok((await localQuestions()).includes(prompt))
    // An expired snapshot is discarded before the first provider response. A
    // different account's cache is never used as a fallback or cleared here.
    const foreign = 'lm:questions:1:did:plc:someoneelse'
    await page.evaluate(({foreign, did}) => {
      const key = 'lm:questions:1:' + did
      const snapshot = JSON.parse(localStorage.getItem(key)!)
      localStorage.setItem(foreign, JSON.stringify(snapshot))
      localStorage.setItem(key, JSON.stringify({...snapshot, checked: Date.now() - 8 * 86_400_000}))
    }, {foreign, did})
    const waiting = Promise.withResolvers<void>()
    hold = waiting.promise
    await page.reload()
    await page.getByText('Checking your Space…', {exact:true}).waitFor()
    assert.ok(await page.locator('#walk').isHidden())
    assert.equal(await page.evaluate(did => localStorage.getItem('lm:questions:1:' + did), did), null)
    hold = undefined
    waiting.resolve()
    await ready()
    await click('logout')
    await page.locator('#sign-in:enabled').waitFor()
    assert.ok(await page.evaluate(key => localStorage.getItem(key), foreign))
    await page.evaluate(key => localStorage.removeItem(key), foreign)
    assert.equal(await localQuestions(), '')
    // Restore an actual grant from the read-only website using the new client.
    await page.evaluate(() => sessionStorage.setItem('test:readOnly', 'true'))
    await page.reload()
    await click('sign-in')
    await page.locator('#account-handle').waitFor()
    await page.fill('#account-handle', 'walker.test')
    await click('continue')
    await ready()
    await page.evaluate(() => sessionStorage.removeItem('test:readOnly'))
    await page.reload()
    await ready()
    await page.fill('#reply', unsent)
    await page.getByRole('button', {name:'Allow replies'}).click()
    await page.getByRole('button', {name:'Finish walk'}).waitFor()
    await ready()
    assert.equal(logins, 3)
    assert.equal(writes, 4)
    assert.equal(await page.inputValue('#reply'), unsent)
    await page.reload()
    await ready()
    assert.equal(logins, 3)
    assert.equal(await page.locator('#finish').textContent(), 'Finish walk')
    page.once('dialog', dialog => dialog.accept())
    await click('logout')
    await page.locator('#sign-in:enabled').waitFor()
    assert.equal(await localQuestions(), '')
    assert.deepEqual(await walks(), [])
    assert.ok(!await page.evaluate(() => Object.keys(sessionStorage).some(k => k.startsWith('lm:walk:'))))
    await page.reload()
    await page.locator('#sign-in:enabled').waitFor()
    await page.goto(origin + '/#state=bogus&code=bogus')
    await page.reload()
    await page.getByText(/Couldn’t finish sign-in/).waitFor()
    assert.equal(page.url(), origin + '/')
    await page.goto(origin + '/#state=bogus&error=access_denied')
    await page.reload()
    await page.getByText('Sign-in canceled.').waitFor()
    assert.equal(page.url(), origin + '/')
    assert.deepEqual(errors, [])
    console.log('PASS  OAuth, warm cache, refresh, drafts, retry, CLI, offline, conflicts, policy, expiry, account isolation, permission upgrade, sign out')
  } catch (error) {
    console.error((await page.locator('main').innerText({timeout:1000}).catch(() => '')).slice(0,280), errors)
    throw error
  }
} finally {
  await browser.close()
}
