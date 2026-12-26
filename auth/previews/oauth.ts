import {atprotoLoopbackClientMetadata} from '@atproto/oauth-client-browser'
import {webClient} from '../clients.ts'

export function oauthOptions() {
  if (location.hostname === 'localhost') location.replace(location.href.replace('localhost', '127.0.0.1'))
  const scope = webClient.scope
  const params = new URLSearchParams({scope, redirect_uri: location.origin + location.pathname})
  const clientMetadata = atprotoLoopbackClientMetadata('http://localhost?' + params)
  return {options: {clientMetadata, handleResolver: 'https://public.api.bsky.app'}, scope}
}
