import type {BrowserOAuthClientOptions} from '@atproto/oauth-client-browser'
import {webClient} from '../../clients.ts'

export function oauthOptions() {
  const options: BrowserOAuthClientOptions = {
    clientMetadata: {
      ...webClient,
      redirect_uris: [...webClient.redirect_uris],
      grant_types: [...webClient.grant_types],
      response_types: [...webClient.response_types],
    },
    handleResolver: 'https://public.api.bsky.app',
  }
  return {options, scope: webClient.scope}
}
