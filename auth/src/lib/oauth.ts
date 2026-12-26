import {atprotoLoopbackClientMetadata, type BrowserOAuthClientOptions} from '@atproto/oauth-client-browser'
import {webClient} from '../../clients.ts'

export function oauthOptions() {
  const scope = webClient.scope
  const handleResolver = 'https://public.api.bsky.app'
  if (import.meta.env.DEV) {
    if (location.hostname === 'localhost') location.replace(location.href.replace('localhost', '127.0.0.1'))
    const params = new URLSearchParams({scope, redirect_uri: location.origin + location.pathname})
    const clientMetadata = atprotoLoopbackClientMetadata('http://localhost?' + params)
    return {options: {clientMetadata, handleResolver}, scope}
  }
  const options: BrowserOAuthClientOptions = {
    clientMetadata: {
      ...webClient,
      redirect_uris: [...webClient.redirect_uris],
      grant_types: [...webClient.grant_types],
      response_types: [...webClient.response_types],
    },
    handleResolver,
  }
  return {options, scope}
}
