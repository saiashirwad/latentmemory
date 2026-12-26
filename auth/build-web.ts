import {build} from 'esbuild'
import {copyFileSync, mkdirSync, rmSync, writeFileSync} from 'node:fs'
import {webClient} from './clients.ts'
import {lagoon} from './web/lagoon.ts'

process.chdir(import.meta.dirname)
const outdir = 'site'
rmSync(outdir, {recursive: true, force: true})
mkdirSync(outdir)
for (const file of ['index.html', 'privacy.html', '404.html', '_headers', 'site.css']) {
  copyFileSync('web/' + file, outdir + '/' + file)
}
copyFileSync('../ios/Fonts/Outfit.ttf', outdir + '/outfit.ttf')
copyFileSync('../ios/Fonts/Outfit-OFL.txt', outdir + '/Outfit-OFL.txt')
copyFileSync('../ios/Assets.xcassets/AppIcon.appiconset/Space.png', outdir + '/icon.png')
writeFileSync(outdir + '/client-metadata.json', JSON.stringify(webClient, null, 2) + '\n')
writeFileSync(outdir + '/lagoon.svg', lagoon())
await build({
  absWorkingDir: import.meta.dirname, entryPoints: ['web/main.ts'], outfile: outdir + '/app.js',
  bundle: true, minify: true, legalComments: 'inline', platform: 'browser', format: 'esm', target: 'es2022',
})
