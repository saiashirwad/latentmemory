import {build} from 'esbuild'
import {createHash} from 'node:crypto'
import {readFileSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

const output = resolve(process.argv[2])
process.chdir(import.meta.dirname)
const bundle = await build({
  absWorkingDir: import.meta.dirname, entryPoints: ['render.ts'], bundle: true, minify: true, platform: 'browser', target: 'safari18',
  write: false, legalComments: 'inline',
})
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const hash = createHash('sha256').update(script).digest('base64')
const font = name => readFileSync('../ios/Fonts/' + name + '.ttf').toString('base64')
writeFileSync(output, [
  '<!doctype html><html><head><meta charset="utf-8">',
  '<meta name="viewport" content="width=device-width,initial-scale=1">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'; ' +
    'font-src data:; style-src \'unsafe-inline\'; script-src \'sha256-' + hash + '\'">',
  '<style>',
  '@font-face{font-family:Outfit;font-weight:100 900;src:url(data:font/ttf;base64,' + font('Outfit') + ')}',
  '@font-face{font-family:Mono;src:url(data:font/ttf;base64,' + font('DMMono') + ')}',
  readFileSync('study.css', 'utf8'),
  '</style></head><body><main dir="auto"></main><script>' + script + '</script></body></html>',
].join('\n'))
