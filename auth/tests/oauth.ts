import {atprotoLoopbackClientMetadata, type BrowserOAuthClientOptions} from '@atproto/oauth-client-browser'
import {webClient} from '../clients.ts'

// Defined only by the test build, with a fresh disposable account per run.
declare const __TEST_ACCOUNT__: {did: `did:plc:${string}`; plcDirectoryUrl: string}

export function oauthOptions() {
  const scope = sessionStorage.getItem('test:readOnly')
    ? webClient.scope.replace('&action=create', '')
    : webClient.scope
  const params = new URLSearchParams({scope, redirect_uri: location.origin + '/'})
  const options: BrowserOAuthClientOptions = {
    clientMetadata: atprotoLoopbackClientMetadata('http://localhost?' + params),
    allowHttp: true,
    plcDirectoryUrl: __TEST_ACCOUNT__.plcDirectoryUrl,
    handleResolver: {
      async resolve(name) {
        if (name !== 'walker.test') throw new Error('Unknown handle')
        return __TEST_ACCOUNT__.did
      },
    },
  }
  return {options, scope}
}
