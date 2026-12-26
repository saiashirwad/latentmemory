// Local studies only. The shipping build never copies these pages.
import {build} from 'esbuild'
import {copyFileSync, readFileSync, readdirSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
process.chdir(import.meta.dirname)
const site = resolve('../../site')
const original = readFileSync(site + '/index.html', 'utf8')
const asset = suffix => '/assets/' + readdirSync(site + '/assets').find(file => file.endsWith('-' + suffix))
// The park and player are identical to the shipped bundle. Only swap the scenery.
copyFileSync('specimens.webp', site + '/assets/specimens.webp')
const parks = {elm:'Elm Walk', common:'The Common', pond:'October Pond'}
const scenes = {...parks, heather:'Violet hills', ochre:'Golden mesa', blossom:'Cherry park'}
for (const [name, title] of Object.entries(scenes)) {
  const artwork = name === 'elm' ? asset('elm.webp') : '/assets/' + name + '.webp'
  if (name !== 'elm') copyFileSync(name + '.webp', site + artwork)
  const html = original.replace('<title>Latent Memory</title>', '<title>Latent Memory · ' + title + '</title>')
    .replace('data-walk="elm"', 'data-walk="' + name + '"')
    .replace(asset('elm.webp'), artwork)
    .replace(asset('grove.webp'), name in parks ? asset('grove.webp') : '/assets/specimens.webp')
  writeFileSync(site + '/' + name + '.html', html)
}
await build({absWorkingDir:import.meta.dirname, entryPoints:['../../web/lake.js'], outfile:site + '/assets/lake.js', bundle:true, minify:true, format:'esm'})
writeFileSync(site + '/lake.html', original.replace(' data-walk="elm"', '')
  .replace(asset('demo.js'), '/assets/lake.js').replace(asset('elm.webp'), asset('lakeshore.webp'))
  .replace(/<img hidden class="(trees|paint)"[^>]*>/g, ''))

// Inspect or scrub the same screen at iPhone size without loading any artwork.
await build({absWorkingDir: import.meta.dirname, entryPoints:['phone-preview.js'], outfile:site + '/assets/phone-preview.js', bundle:true, minify:true, format:'esm'})
copyFileSync('phone-preview.css', site + '/assets/phone-preview.css')
writeFileSync(site + '/phone.html', `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Latent Memory · Phone</title>
  <link rel="icon" href="/icon.png">
  <link rel="stylesheet" href="${asset('site.css')}">
  <link rel="stylesheet" href="${asset('demo.css')}">
  <link rel="stylesheet" href="/assets/phone-preview.css">
  <script type="module" src="/assets/phone-preview.js"></script>
</head>
<body><main>
  ${readFileSync('../../web/phone.html','utf8')}
  <audio controls preload="metadata" src="${asset('recall.mp3')}"></audio>
  <div id="demo-caption" hidden></div>
</main></body></html>`)
