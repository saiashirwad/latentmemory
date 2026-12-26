import {atprotoLoopbackClientMetadata} from '@atproto/oauth-client-browser'
import {webClient} from '../../clients.ts'
import {start} from '../../web/app.ts'

// Keep OAuth on the same loopback origin for the entire local flow.
if (location.hostname === 'localhost') {
  location.replace(location.href.replace('localhost', '127.0.0.1'))
} else {
  const scope = webClient.scope
  const params = new URLSearchParams({scope, redirect_uri:location.origin + location.pathname})
  const clientMetadata = atprotoLoopbackClientMetadata('http://localhost?' + params)
  start({clientMetadata, handleResolver:'https://public.api.bsky.app'}, scope).then(() => {
    const dialog = document.querySelector('#signin')
    if (!dialog) return
    document.querySelector('#choose-account').onclick = () => {
      document.querySelector('#welcome audio').pause()
      dialog.showModal()
    }
    dialog.querySelector('.close').onclick = () => dialog.close()
    dialog.querySelector('form').addEventListener('submit', () => {
      if (dialog.querySelector('input').validity.valid) dialog.close()
    })
  })
}
