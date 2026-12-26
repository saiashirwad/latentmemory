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
copyFileSync('../ios/Fonts/DMMono-OFL.txt', outdir + '/DMMono-OFL.txt')
copyFileSync('../ios/Assets.xcassets/AppIcon.appiconset/Space.png', outdir + '/icon.png')
writeFileSync(outdir + '/client-metadata.json', JSON.stringify(webClient, null, 2) + '\n')
const bundle = await build({
  absWorkingDir: import.meta.dirname, entryPoints: ['web/main.ts', 'web/demo.js'], outdir, write: false,
  bundle: true, minify: true, legalComments: 'inline', platform: 'browser', format: 'esm', target: 'es2022',
})

// Only content-addressed assets get long-lived browser caching. Keep the
// document and OAuth registration at fixed, revalidated URLs.
function asset(name: string, data: string | Uint8Array) {
  const path = '/assets/' + hash('sha256', data).slice(0, 16) + '-' + name
  writeFileSync(outdir + path, data)
  return path
}
const script = asset('app.js', bundle.outputFiles.find(file => file.path.endsWith('/main.js'))!.contents)
const font = asset('outfit.ttf', readFileSync('../ios/Fonts/Outfit.ttf'))
const mono = asset('dm-mono.ttf', readFileSync('../ios/Fonts/DMMono.ttf'))
const landscape = asset('lagoon.svg', lagoon())
const style = asset('site.css', readFileSync('web/site.css', 'utf8')
  .replaceAll('/outfit.ttf', font).replaceAll('/lagoon.svg', landscape))
const demo = new Map(['elm.webp', 'grove.webp', 'lakeshore.webp', 'walker.webp', 'tap.webp', 'recall.mp3'].map(name =>
  ['/' + name, asset(name, readFileSync('web/' + name))] as const))
demo.set('/demo.js', asset('demo.js', bundle.outputFiles.find(file => file.path.endsWith('/demo.js'))!.contents))
const phone = readFileSync('web/phone.html', 'utf8')
const phoneStyle = readFileSync('web/phone.css', 'utf8').replaceAll('/dm-mono.ttf', mono)
const demoStyle = readFileSync('web/demo.css', 'utf8').replaceAll('/walker.webp', demo.get('/walker.webp')!)
demo.set('/demo.css', asset('demo.css', [demoStyle, phoneStyle, readFileSync('web/park.css', 'utf8')].join('\n')))
for (const file of ['index.html', 'privacy.html', '404.html']) {
  let html = readFileSync('web/' + file, 'utf8')
    .replace('<!-- walk phone -->', phone)
    .replaceAll('/site.css', style).replaceAll('/outfit.ttf', font).replaceAll('/app.js', script)
  for (const [name, path] of demo) html = html.replaceAll(name, path)
  writeFileSync(outdir + '/' + file, html)
}
