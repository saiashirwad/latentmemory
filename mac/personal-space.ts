import {SpaceRef, ensureValidNsid, ensureValidRecordKey} from '@atproto/syntax'
import type {OAuthSession} from '@atproto/oauth-client-node'
import {Effect, Schema} from 'effect'
import {SpaceError, spaceRequest, verifySpace} from '../auth/space.ts'
export {SpaceError}

export type Account = Pick<OAuthSession, 'did' | 'fetchHandler'>
export type Library = {spaceType: string, skey: string, collection: string}
type Access = 'read_self' | 'create' | 'update' | 'delete'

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

// No public repository fallback. Scope the collection and account at client
// construction. A caller can only supply the key and application fields.
export function personalSpace(account: Account, library: Library) {
  const {spaceType, skey, collection} = checked(library)
  const repo = account.did
  const ref = new SpaceRef(repo, spaceType, skey)
  const space = ref.toString()
  const target = {space, repo, collection}

  const call = spaceRequest(account)

  function request<T>(work: () => Promise<T>) {
    return Effect.tryPromise({
      try: work,
      catch: error => error instanceof SpaceError ? error :
        new SpaceError('Unexpected', 'Could not confirm the personal Space response. Check connectivity and sign-in.'),
    })
  }

  const open = (create = false) => request(() => verifySpace(call, space, library, create))
  const operation = <T>(work: () => Promise<T>) => Effect.andThen(open(), request(work))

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
    open,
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
