import {build} from 'esbuild'
import {hash} from 'node:crypto'
import {copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs'
import {webClient} from './clients.ts'
import {lagoon} from './web/lagoon.ts'

process.chdir(import.meta.dirname)
const outdir = 'site'
rmSync(outdir, {recursive: true, force: true})
mkdirSync(outdir + '/assets', {recursive: true})
copyFileSync('web/_headers', outdir + '/_headers')
copyFileSync('../ios/Fonts/Outfit-OFL.txt', outdir + '/Outfit-OFL.txt')
copyFileSync('../ios/Assets.xcassets/AppIcon.appiconset/Space.png', outdir + '/icon.png')
writeFileSync(outdir + '/client-metadata.json', JSON.stringify(webClient, null, 2) + '\n')
const bundle = await build({
  absWorkingDir: import.meta.dirname, entryPoints: ['web/main.ts'], write: false,
  bundle: true, minify: true, legalComments: 'inline', platform: 'browser', format: 'esm', target: 'es2022',
})

// Only content-addressed assets get long-lived browser caching. Keep the
// document and OAuth registration at fixed, revalidated URLs.
function asset(name: string, data: string | Uint8Array) {
  const path = '/assets/' + hash('sha256', data).slice(0, 16) + '-' + name
  writeFileSync(outdir + path, data)
  return path
}
const script = asset('app.js', bundle.outputFiles[0].contents)
const font = asset('outfit.ttf', readFileSync('../ios/Fonts/Outfit.ttf'))
const landscape = asset('lagoon.svg', lagoon())
const style = asset('site.css', readFileSync('web/site.css', 'utf8')
  .replaceAll('/outfit.ttf', font).replaceAll('/lagoon.svg', landscape))
for (const file of ['index.html', 'privacy.html', '404.html']) {
  const html = readFileSync('web/' + file, 'utf8')
    .replaceAll('/site.css', style).replaceAll('/outfit.ttf', font).replaceAll('/app.js', script)
  writeFileSync(outdir + '/' + file, html)
}
