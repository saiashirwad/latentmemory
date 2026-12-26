import {readFileSync, writeFileSync} from 'node:fs'
import {defineConfig} from 'astro/config'
import type {AstroIntegration} from 'astro'
import svelte from '@astrojs/svelte'

// Cloudflare's static host reads _headers. Let Astro generate hashes for its
// hydration code, then include them in the site's existing restrictive policy.
const headers: AstroIntegration = {
  name: 'static-site-headers',
  hooks: {
    'astro:config:done'({setAdapter}) {
      setAdapter({
        name: 'static-site-headers',
        entrypointResolution: 'auto',
        adapterFeatures: {buildOutput: 'static', staticHeaders: true},
        supportedAstroFeatures: {staticOutput: 'stable', sharpImageService: 'stable'},
      })
    },
    'astro:build:generated'({dir, routeToHeaders}) {
      const policy = routeToHeaders.get('/')?.headers.get('content-security-policy')
      if (!policy) throw new Error('Missing CSP for the landing page')
      const template = readFileSync(new URL('./public/_headers', import.meta.url), 'utf8')
      writeFileSync(new URL('_headers', dir), template.replace('Content-Security-Policy: ', 'Content-Security-Policy: ' + policy + ' '))
    },
  },
}

export default defineConfig({
  site: 'https://latentmemory.app',
  outDir: './site',
  build: {format: 'file', assets: 'assets', inlineStylesheets: 'never'},
  integrations: [svelte(), headers],
  security: {csp: true},
  markdown: {syntaxHighlight: false},
  vite: {
    define: {'import.meta.env.LOCAL_STUDIES': 'false'},
    build: {assetsInlineLimit: 0},
    server: {fs: {allow: ['.', '../ios/Fonts']}},
  },
  devToolbar: {enabled: false},
})
