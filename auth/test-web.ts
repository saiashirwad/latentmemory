import assert from 'node:assert/strict'
import {spawn, execFileSync} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {createInterface} from 'node:readline'
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {webClient} from './clients.ts'

// Exercise the actual browser SDK, DPoP, consent, signed requests and IDB.
// Only this test bundle can use insecure loopback hosts or synthetic identities.
const origin = 'http://127.0.0.1:45543'
const browser = await chromium.launch({channel: 'chrome'})
const fixture = spawn(process.execPath, ['../tests/at-pds/serve.ts'], {
  stdio: ['ignore', 'pipe', 'inherit'],
  env: {...process.env, LM_TEST_PDS_PORT: '0', LM_TEST_PDS_OAUTH: '1'},
})
const closed = once(fixture, 'exit')
try {
  const {value: file} = await createInterface({input: fixture.stdout})[Symbol.asyncIterator]().next()
  assert.ok(file, 'Test PDS did not start')
  const {did, identifier, service, plcDirectoryUrl, consentURL} = JSON.parse(readFileSync(file, 'utf8'))
  assert.equal(new URL(service).hostname, '127.0.0.1')
  const auth = 'http://localhost:' + new URL(service).port
  const script = await build({
    stdin: {resolveDir: process.cwd(), contents: `
      import {start} from './web/app.ts'
      import {atprotoLoopbackClientMetadata} from '@atproto/oauth-client-browser'
      const scope = ${JSON.stringify(webClient.scope)}
      start({
        clientMetadata: atprotoLoopbackClientMetadata('http://localhost?' + new URLSearchParams({scope, redirect_uri: location.origin + '/'})),
        allowHttp: true, plcDirectoryUrl: ${JSON.stringify(plcDirectoryUrl)},
        handleResolver: {resolve: async () => ${JSON.stringify(did)}},
      }, scope)
    `},
    bundle: true, platform: 'browser', format: 'esm', write: false,
  })
  const page = await browser.newPage({viewport: {width: 390, height: 844}})
  page.setDefaultTimeout(10_000)
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.name))
  const headers = Object.fromEntries(readFileSync('site/_headers','utf8').trim().split('\n').slice(1)
    .map(line => line.replace('connect-src https:', 'connect-src http://localhost:* http://127.0.0.1:*').trim().split(/: (.*)/).slice(0, 2)))
  let logins = 0
  let creates = 0
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin === origin) {
      if (url.pathname === '/app.js') return route.fulfill({contentType:'text/javascript', body: script.outputFiles[0].text, headers})
      return route.fulfill({path: resolve('site', url.pathname.slice(1) || 'index.html'), headers})
    }
    if (url.origin === auth && url.pathname === '/oauth/authorize') {
      ++logins
      const response = await fetch(consentURL, {method:'POST', body: JSON.stringify({url: url.href}), redirect:'error'})
      assert.ok(response.ok, 'Disposable consent failed')
      const {redirect} = await response.json()
      assert.equal(new URL(redirect).origin, origin)
      return route.fulfill({status:302, headers:{location:redirect}})
    }
    if (url.origin === plcDirectoryUrl) {
      const response = await route.fetch()
      return route.fulfill({response, headers:{'access-control-allow-origin':'*', 'content-type':'application/json'}})
    }
    if (url.origin === auth) {
      if (url.pathname.endsWith('createSpace') && route.request().method() === 'POST') ++creates
      // The issuer advertises localhost but the disposable PDS only binds IPv4.
      const response = await route.fetch({
        url: service + url.pathname + url.search,
        headers: {...route.request().headers(), host: url.host}, maxRedirects: 0,
      })
      return route.fulfill({response})
    }
    throw new Error('Unexpected origin ' + url.origin)
  })
  const click = (id: string) => page.locator('#'+id).click()
  const heading = async () => {
    await page.locator('#heading').waitFor()
    return page.locator('#heading').innerText()
  }
  try {
    await page.goto(origin)
    await click('other')
    await page.fill('#handle', 'not-a-handle')
    await page.press('#handle','Enter')
    await page.getByText(/Enter a full handle/).waitFor()
    await page.fill('#handle', '@' + identifier)
    await page.press('#handle','Enter')
    assert.equal(await heading(), 'Set up your Space')
    assert.equal(page.url(), origin + '/')
    assert.equal(creates, 0)
    await click('action')
    await page.getByText('Space connected').waitFor()
    assert.equal(creates, 1)
    await click('action')
    await page.getByText(/No questions yet/).waitFor()
    await page.keyboard.press('Escape')
    const prompt = 'Is <strong> markup shown literally?'
    execFileSync('../lm', ['add', '--prompt', prompt, '--notebook', 'Web test', '--context', 'private test criteria'], {
      env: {...process.env, LM_AT_FIXTURE: file},
    })
    await page.reload()
    assert.equal(await heading(), 'Space connected')
    assert.equal(logins, 1)
    assert.equal(creates, 1)
    await click('action')
    await page.getByText(prompt, {exact:true}).waitFor()
    assert.equal(await page.locator('#questions strong').count(), 0)
    assert.ok(!(await page.locator('body').innerText()).includes('private test criteria'))
    await page.keyboard.press('Escape')
    await click('logout')
    await page.locator('#bluesky:enabled').waitFor()
    await page.reload()
    await page.locator('#bluesky:enabled').waitFor()
    await page.goto(origin + '/#state=bogus&code=bogus')
    await page.reload()
    await page.getByText(/Couldn’t finish sign-in/).waitFor()
    assert.equal(page.url(), origin + '/')
    await page.goto(origin + '/#state=bogus&error=access_denied')
    await page.reload()
    await page.getByText('Sign-in canceled.').waitFor()
    assert.equal(page.url(), origin + '/')
    assert.deepEqual(errors, [])
    console.log('PASS  Custom handle → OAuth → personal Space → questions → session restore → sign out → stale callback → cancellation')
  } catch (error) {
    console.error((await page.locator('main').innerText({timeout:1000}).catch(() => '')).slice(0,280), errors)
    throw error
  }
} finally {
  await browser.close()
  fixture.kill()
  await closed
}
