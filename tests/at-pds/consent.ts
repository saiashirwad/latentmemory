import assert from 'node:assert/strict'
import { request } from 'node:http'
import { text } from 'node:stream/consumers'
import { API_ENDPOINT_PREFIX, CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '@atproto/oauth-provider-api'

type Account = { port: number, identifier: string, password: string, did: string }

// A tiny browser for a single disposable account. Connect to the pinned local
// PDS, do normal sign-in and consent, then hand the callback back to the test.
// No client-supplied host is ever contacted. HTTP redirects are never followed.
export async function approve(account: Account, input: string) {
  const { port, identifier, password, did } = account
  const origin = 'http://localhost:' + port
  const landing = new URL(input)
  assert.equal(landing.origin, origin)
  assert.equal(landing.pathname, '/oauth/authorize')
  assert.ok(!landing.username && !landing.password && !landing.hash)
  const client = new URL(landing.searchParams.get('client_id')!)
  assert.equal(client.origin, 'http://localhost')
  const scope = client.searchParams.get('scope') ?? 'atproto'
  const cookies = new Map<string, string>()

  function send(path: string, data?: object) {
    return new Promise<string>((resolve, reject) => {
      const req = request({
        hostname: '127.0.0.1', port, path, method: data ? 'POST' : 'GET',
        headers: {
          host: 'localhost:' + port,
          'sec-fetch-site': data ? 'same-origin' : 'none',
          'sec-fetch-mode': data ? 'same-origin' : 'navigate',
          'sec-fetch-dest': data ? 'empty' : 'document',
          ...(data && {
            origin, referer: landing.href, 'content-type': 'application/json',
            cookie: [...cookies].map(([k, v]) => k + '=' + v).join('; '),
            [CSRF_HEADER_NAME]: cookies.get(CSRF_COOKIE_NAME)!,
          }),
        },
      }, (res) => {
        for (const entry of res.headers['set-cookie'] ?? []) {
          const pair = entry.split(';')[0]
          const sep = pair.indexOf('=')
          cookies.set(pair.slice(0, sep), pair.slice(sep + 1))
        }
        if (res.statusCode !== 200) {
          res.resume()
          return reject(new Error('PDS authorization failed (HTTP ' + res.statusCode + ')'))
        }
        text(res).then(resolve, reject)
      })
      req.setTimeout(10_000, () => req.destroy(new Error('PDS authorization timed out')))
      req.on('error', reject)
      req.end(data ? JSON.stringify(data) : undefined)
    })
  }

  await send(landing.pathname + landing.search)
  await send(API_ENDPOINT_PREFIX + '/sign-in', { locale: 'en-US', identifier, password, remember: true })
  const result = await send(API_ENDPOINT_PREFIX + '/consent', { did, scope })
  const page = new URL(JSON.parse(result).url)
  assert.equal(page.origin, origin)
  assert.equal(page.pathname, '/oauth/authorize/redirect')
  const mode = page.searchParams.get('redirect_mode')
  assert.ok(mode === 'query' || mode === 'fragment')
  const callback = new URL(page.searchParams.get('redirect_uri')!)
  assert.equal(callback.protocol, 'http:')
  assert.equal(callback.hostname, '127.0.0.1')
  assert.ok(!callback.username && !callback.password)
  const params = mode === 'fragment' ? new URLSearchParams() : callback.searchParams
  for (const name of ['iss', 'state', 'code']) {
    const value = page.searchParams.get(name)
    assert.ok(value)
    params.set(name, value)
  }
  if (mode === 'fragment') callback.hash = params.toString()
  return { redirect: callback.href }
}
