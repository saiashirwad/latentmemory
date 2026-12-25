import {SpaceRef, ensureValidNsid, ensureValidRecordKey} from '@atproto/syntax'
import type {OAuthSession} from '@atproto/oauth-client-node'
import {Effect, Schema} from 'effect'

export type Account = Pick<OAuthSession, 'did' | 'fetchHandler'>
export type Library = {spaceType: string, skey: string, collection: string}
type Access = 'read_self' | 'create' | 'update' | 'delete'

const policy = {$type: 'com.atproto.personalspace.policy'}

function checked({spaceType, skey, collection}: Library) {
  ensureValidNsid(spaceType)
  ensureValidNsid(collection)
  ensureValidRecordKey(skey)
  return {spaceType, skey, collection}
}

// Collection scopes restrict writes. Treat read_self as access to the whole
// Space. Use separate Space keys for data with different audiences.
export function spaceScope(library: Library, actions: readonly Access[], provision = false) {
  const {spaceType, skey, collection} = checked(library)
  if (!actions.length) throw new TypeError('Choose at least one action.')
  const params = new URLSearchParams({skey, collection})
  for (const action of new Set(actions)) params.append('action', action)
  if (provision) params.set('manage', 'create')
  return 'atproto space:' + spaceType + '?' + params
}

const Value = Schema.Record(Schema.String, Schema.Unknown)
const page = Schema.decodeUnknownSync(Schema.Struct({
  records: Schema.Array(Schema.Struct({collection: Schema.String, rkey: Schema.String, value: Value})),
  cursor: Schema.optionalKey(Schema.String),
}))
export type SpaceRecord = ReturnType<typeof page>['records'][number]

export class SpaceError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, message: string, status = 0) {
    super(message)
    this.code = code
    this.status = status
  }
}

type Method = 'getSpace' | 'createSpace' | 'getRecord' | 'listRecords' | 'createRecord' | 'putRecord' | 'deleteRecord'

// No public repository fallback. Scope the collection and account at client
// construction. A caller can only supply the key and application fields.
export function personalSpace(account: Account, library: Library) {
  const {spaceType, skey, collection} = checked(library)
  const repo = account.did
  const ref = new SpaceRef(repo, spaceType, skey)
  const space = ref.toString()
  const target = {space, repo, collection}

  async function call(method: Method, data: Record<string, unknown>) {
    const read = method.startsWith('get') || method.startsWith('list')
    const query = read ? '?' + new URLSearchParams(data as Record<string, string>) : ''
    const path = ('/xrpc/com.atproto.space.' + method + query) as `/${string}`
    const response = await account.fetchHandler(path, {
      signal: AbortSignal.timeout(20_000), redirect: 'error',
      ...(!read && {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data)}),
    })
    if (!response.ok) {
      const result = await response.json().catch(() => undefined)
      throw new SpaceError(result?.error ?? 'HTTP', 'Personal Space request failed (HTTP ' + response.status + ').', response.status)
    }
    return response.status === 204 ? {} : await response.json()
  }

  async function verify(create: boolean) {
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

  function operation<T>(work: () => Promise<T>, create = false) {
    return Effect.tryPromise({
      try: async () => { await verify(create); return work() },
      catch: error => error instanceof SpaceError ? error :
        new SpaceError('Unexpected', 'Could not confirm the personal Space response. Check connectivity and sign-in.'),
    })
  }

  function list(limit = 100) {
    return operation(async () => {
      const rows: SpaceRecord[] = []
      const seen = new Set<string>()
      let cursor: string | undefined
      do {
        const args = {...target, limit: String(limit), ...(cursor && {cursor})}
        const result = page(await call('listRecords', args).catch(error => {
          if (!cursor && error instanceof SpaceError && error.code === 'RepoNotFound') return {records: []}
          throw error
        }))
        for (const record of result.records) {
          if (record.collection !== collection || record.value.$type !== collection) {
            throw new SpaceError('Collection', 'Unexpected collection in the Space.')
          }
          rows.push(record)
        }
        cursor = result.cursor
        if (cursor && seen.has(cursor)) throw new SpaceError('Cursor', 'The Space repeated a page. Please retry.')
        if (cursor) seen.add(cursor)
      } while (cursor)
      return rows
    })
  }

  function write(method: 'createRecord' | 'putRecord', rkey: string, fields: Record<string, unknown>) {
    return operation(async () => {
      const uri = ref.recordUri(repo, collection, rkey).toString()
      const record = {...fields, $type: collection}
      const result = await call(method, {...target, rkey, record, validate: false})
      if (!result?.cid || result.uri !== uri) throw new SpaceError('Unconfirmed', 'Unconfirmed Space write.')
      return {uri, cid: result.cid as string}
    })
  }

  return {
    open: (create = false) => operation(async () => ({space}), create),
    list,
    get: (rkey: string) => operation(async () => {
      const uri = ref.recordUri(repo, collection, rkey).toString()
      const result = await call('getRecord', {...target, rkey})
      if (result.uri !== uri || result.value?.$type !== collection) throw new SpaceError('Unexpected', 'Unexpected record.')
      return Schema.decodeUnknownSync(Value)(result.value)
    }),
    create: (rkey: string, value: Record<string, unknown>) => write('createRecord', rkey, value),
    put: (rkey: string, value: Record<string, unknown>) => write('putRecord', rkey, value),
    remove: (rkey: string) => operation(async () => {
      ensureValidRecordKey(rkey)
      await call('deleteRecord', {...target, rkey})
    }),
  }
}
