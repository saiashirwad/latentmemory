// Live smoke test. Use an empty browser profile and stop at the sign-in
// screen. Never enter credentials, grant access or print authorization URLs.
import assert from 'node:assert/strict'
import {chromium} from 'playwright-core'
import {webClient} from './clients.ts'

const metadata = await fetch(webClient.client_id, {redirect: 'error', signal: AbortSignal.timeout(15_000)})
assert.equal(metadata.status, 200)
assert.match(metadata.headers.get('content-type') ?? '', /^application\/json\b/)
assert.match(metadata.headers.get('cache-control') ?? '', /no-cache/)
assert.deepEqual(await metadata.json(), webClient)

const privacy = await fetch(webClient.policy_uri, {redirect: 'error', signal: AbortSignal.timeout(15_000)})
assert.equal(privacy.status, 200)
assert.match(await privacy.text(), /<h1[^>]*>Privacy<\/h1>/)
const browser = await chromium.launch({channel: 'chrome'})
try {
  for (const custom of [false, true]) {
    const page = await browser.newPage({viewport: custom ? {width: 390, height: 844} : {width: 1360, height: 830}})
    try {
      const response = await page.goto(webClient.client_uri)
      assert.equal(response?.status(), 200)
      assert.match(response.headers()['content-security-policy'] ?? '', /script-src 'self'/)
      assert.match(response.headers()['cache-control'] ?? '', /no-cache/)
      if (!custom) {
        const assets = await page.evaluate(() => performance.getEntriesByType('resource')
          .map(entry => new URL(entry.name)).filter(url => url.pathname.startsWith('/assets/')).map(url => url.href))
        for (const name of ['app.js', 'site.css', 'outfit.ttf', 'lagoon.svg']) {
          const path = assets.find(a => a.endsWith('-' + name))
          assert.ok(path, 'Missing ' + name)
          const result = await page.request.head(path)
          assert.equal(result.status(), 200)
          assert.match(result.headers()['cache-control'] ?? '', /immutable/)
        }
        console.log('PASS  Versioned assets with long-lived caching')
      }
      await page.locator('#help').click()
      await page.getByText('Connect your account').waitFor()
      await page.getByRole('button', {name: 'Close'}).click()
      if (custom) {
        await page.locator('#other').click()
        await page.fill('#handle', 'bsky.app')
      }
      const [screen] = await Promise.all([
        page.waitForResponse(response => {
          const url = new URL(response.url())
          return url.origin === 'https://bsky.social' && url.pathname === '/oauth/authorize'
        }),
        custom ? page.press('#handle', 'Enter') : page.locator('#bluesky').click(),
      ])
      const url = new URL(screen.url())
      assert.equal(url.searchParams.get('client_id'), webClient.client_id)
      assert.ok(url.searchParams.get('request_uri'))
      assert.equal(screen.status(), 200)
      console.log('PASS  Bluesky accepted', custom ? 'AT handle discovery' : 'direct sign-in')
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
