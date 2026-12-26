// Optional local studies. Build after build:web to use the real landing page and form.
import {build} from 'esbuild'
import {copyFileSync, readFileSync, writeFileSync} from 'node:fs'
import {resolve} from 'node:path'

process.chdir(import.meta.dirname)
const site = resolve('../../site')
await build({absWorkingDir:import.meta.dirname, entryPoints:['copy.js'], outfile:site+'/assets/copy.js', bundle:true, minify:true, format:'esm'})
copyFileSync('copy.css', site+'/assets/copy.css')
const original = readFileSync(site + '/index.html', 'utf8')
  .replace(/\/assets\/[a-f0-9]+-app\.js/, '/assets/copy.js')
writeFileSync(site + '/think.html', original)

// Hold the real redirect screen for review without starting an OAuth request.
writeFileSync(site + '/signing-in.html', original
  .replace(/<script type="module".*?<\/script>/g, '')
  .replace(/<section id="welcome">.*?<\/section>/s, '')
  .replace('id="loading" hidden', 'id="loading"')
  .replace('id="activity">Connecting', 'id="activity">Signing in')
  .replace('id="signing-account">', 'id="signing-account">@you.bsky.social')
  .replace('class="brand" href="/"', 'class="brand" href="/think.html"'))
for (const [name, headline, label] of [
  ['study', 'Study as you <em>walk.</em>', 'Sign in with AT Protocol'],
  ['recall', 'What <em>stuck?</em>', 'Sign in with your handle'],
]) {
  const html = original
    .replace('<body data-walk=', '<body data-copy="'+name+'" data-walk=')
    .replace('<h1>Think out loud.</h1>', '<h1>'+headline+'</h1>')
    .replace(/<form id="handle">.*?<\/form>/s, form => `
      <button id="choose-account">${label}
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
      </button>
      <dialog id="signin" aria-labelledby="signin-title">
        <div class="dialog-head"><h2 id="signin-title">Sign in with AT Protocol</h2>
          <button type="button" class="close" aria-label="Close">×</button>
        </div>
        <label for="account-handle">Your handle</label>
        ${form.replace('<input ', '<input autofocus ').replace('>Sign in', '>Continue')}
      </dialog>`)
    .replace('</head>', '<link rel="stylesheet" href="/assets/copy.css"></head>')
  writeFileSync(site+'/'+name+'.html', html)
}
