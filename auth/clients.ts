// Both native clients use device-local callbacks. iOS chooses a port at runtime.
const common = {
  application_type: 'native',
  scope: 'atproto space:app.latentmemory.library?skey=personal&collection=app.latentmemory.entry&action=read_self&action=create&manage=create',
  grant_types: ['authorization_code', 'refresh_token'],
  response_types: ['code'],
  token_endpoint_auth_method: 'none',
  dpop_bound_access_tokens: true,
} as const

export const clients = {
  ios: {
    ...common,
    client_id: 'https://auth.latentmemory.app/ios.json',
    client_name: 'Latent Memory for iPhone',
    redirect_uris: ['http://127.0.0.1/'],
  },
  mac: {
    ...common,
    client_id: 'https://auth.latentmemory.app/mac.json',
    client_name: 'Latent Memory for Mac',
    redirect_uris: ['http://127.0.0.1:48137/callback'],
  },
} as const

// Each client has its own grant. All three can append a finished walk.
export const webClient = {
  ...common,
  application_type: 'web',
  client_id: 'https://latentmemory.app/client-metadata.json',
  client_uri: 'https://latentmemory.app/',
  client_name: 'Latent Memory',
  logo_uri: 'https://latentmemory.app/icon.png',
  policy_uri: 'https://latentmemory.app/privacy',
  redirect_uris: ['https://latentmemory.app/'],
} as const
