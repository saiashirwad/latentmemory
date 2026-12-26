import {webClient} from '../clients.ts'
import {start} from './app.ts'

start({
  clientMetadata: {...webClient, redirect_uris: [...webClient.redirect_uris],
    grant_types: [...webClient.grant_types], response_types: [...webClient.response_types]},
  handleResolver: 'https://public.api.bsky.app',
}, webClient.scope)
