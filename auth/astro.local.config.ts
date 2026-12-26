import {fileURLToPath} from 'node:url'
import type {AstroUserConfig} from 'astro'
import site from './astro.config.ts'

// Keep loopback OAuth and the design studies out of release builds.
export default {
  ...site,
  outDir: './site-preview',
  integrations: [...(site.integrations ?? []), {
    name: 'walk-studies',
    hooks: {
      'astro:config:setup'({injectRoute}) {
        injectRoute({pattern: '/[study]', entrypoint: './previews/[study].astro'})
        injectRoute({pattern: '/phone', entrypoint: './previews/phone.astro'})
      },
    },
  }],
  vite: {
    ...site.vite,
    define: {'import.meta.env.LOCAL_STUDIES': 'true'},
    resolve: {alias: {'@oauth': fileURLToPath(new URL('./previews/oauth.ts', import.meta.url))}},
  },
} satisfies AstroUserConfig
