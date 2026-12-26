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
  for (const mobile of [false, true]) {
    const page = await browser.newPage({viewport: mobile ? {width: 390, height: 844} : {width: 1360, height: 830}})
    try {
      const response = await page.goto(webClient.client_uri)
      assert.equal(response?.status(), 200)
      assert.match(response.headers()['content-security-policy'] ?? '', /script-src 'self'/)
      assert.match(response.headers()['cache-control'] ?? '', /no-cache/)
      if (!mobile) {
        const assets = await page.evaluate(() => performance.getEntriesByType('resource')
          .map(entry => new URL(entry.name)).filter(url => url.pathname.startsWith('/assets/')).map(url => url.href))
        for (const name of ['Outfit', 'elm', 'tree', 'oak', 'sand', 'walker']) {
          assert.ok(assets.some(asset => asset.includes('/' + name + '.')), 'Missing ' + name)
        }
        assert.ok(!assets.some(asset => /\/(bend|tap|recall)\./.test(asset)), 'Loaded an offscreen asset')
        for (const path of new Set(assets)) {
          assert.match(new URL(path).pathname, /\.[\w-]{8,}\.\w+$/)
          const result = await page.request.head(path)
          assert.equal(result.status(), 200)
          assert.match(result.headers()['cache-control'] ?? '', /immutable/)
        }
        console.log('PASS  Versioned assets with long-lived caching')
      }
      await page.fill('#account-handle', 'bsky.app')
      const [screen] = await Promise.all([
        page.waitForResponse(response => {
          const url = new URL(response.url())
          return url.origin === 'https://bsky.social' && url.pathname === '/oauth/authorize'
        }),
        page.locator('#sign-in').click(),
      ])
      const url = new URL(screen.url())
      assert.equal(url.searchParams.get('client_id'), webClient.client_id)
      assert.ok(url.searchParams.get('request_uri'))
      assert.equal(screen.status(), 200)
      console.log('PASS  Bluesky accepted', mobile ? 'mobile sign-in' : 'desktop sign-in')
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
