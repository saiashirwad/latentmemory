import * as Cloudflare from '@alchemy.run/cloudflare'
import * as Alchemy from 'alchemy'
import * as Effect from 'effect/Effect'

export default Alchemy.Stack(
  'latentmemory-auth',
  {providers: Cloudflare.providers(), state: Cloudflare.state()},
  Effect.gen(function* () {
    const site = yield* Cloudflare.Website.StaticSite('Metadata', {
      name: 'latentmemory-auth',
      command: 'node build.ts',
      outdir: 'dist',
      domain: 'auth.latentmemory.app',
      workersDev: {enabled: false, previewsEnabled: false},
    })
    // The exact apex route sits above the previous landing page. Keep the
    // existing API, native OAuth metadata and other subdomains independent.
    const zone = Cloudflare.Zone.Zone.lookup({name: 'latentmemory.app'})
    // Redirect only the site. A zone-wide HTTPS setting would also change the API.
    yield* Cloudflare.PageRule.PageRule('WebHttps', {
      zoneId: zone.zoneId,
      target: 'http://latentmemory.app/*',
      actions: [{id: 'always_use_https'}],
    })
    yield* Cloudflare.Website.StaticSite('Web', {
      name: 'latentmemory-web',
      command: 'node build-web.ts',
      outdir: 'site',
      assets: {notFoundHandling: '404-page'},
      routes: [{pattern: 'latentmemory.app/*', zoneName: 'latentmemory.app'}],
      workersDev: {enabled: false, previewsEnabled: false},
    })
    return {urls: site.urls, web: 'https://latentmemory.app/'}
  }),
)
