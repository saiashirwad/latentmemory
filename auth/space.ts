// The website and agent open precisely the same DID-owned personal Space.
export const library = {spaceType: 'app.latentmemory.library', skey: 'personal', collection: 'app.latentmemory.entry'}
const policy = {$type: 'com.atproto.personalspace.policy'}

export class SpaceError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, message: string, status = 0) {
    super(message)
    this.code = code
    this.status = status
  }
}

type Caller = {
  fetchHandler: (path: `/${string}`, options: RequestInit) => Promise<Response>
}
type Method = 'getSpace' | 'createSpace' | 'getRecord' | 'listRecords' | 'createRecord' | 'putRecord' | 'deleteRecord'

export function spaceRequest(account: Caller, lifetime?: AbortSignal) {
  return async (method: Method, data: Record<string, unknown>) => {
    const read = method.startsWith('get') || method.startsWith('list')
    const query = read ? '?' + new URLSearchParams(data as Record<string, string>) : ''
    const timeout = AbortSignal.timeout(20_000)
    const response = await account.fetchHandler(`/xrpc/com.atproto.space.${method}${query}`, {
      signal: lifetime ? AbortSignal.any([lifetime, timeout]) : timeout, redirect: 'error', cache: 'no-store',
      ...(!read && {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data)}),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => undefined)
      throw new SpaceError(result?.error ?? 'HTTP', 'Personal Space request failed (HTTP ' + response.status + ').', response.status)
    }
    return response.status === 204 ? {} : await response.json()
  }
}

export async function verifySpace(call: ReturnType<typeof spaceRequest>, space: string,
  {spaceType, skey}: typeof library, create: boolean) {
  let result
  try { result = await call('getSpace', {space}) }
  catch (error) {
    if (!create || !(error instanceof SpaceError && error.code === 'SpaceNotFound')) throw error
    try { await call('createSpace', {spaceType, skey, policy}) }
    catch (race) {
      if (!(race instanceof SpaceError && race.code === 'SpaceAlreadyExists')) throw race
    }
    result = await call('getSpace', {space})
  }
  if (result?.space !== space || result?.policy?.$type !== policy.$type) {
    throw new SpaceError('Policy', 'Expected your own personal Space. Refusing a shared or different Space.')
  }
  return {space}
}
