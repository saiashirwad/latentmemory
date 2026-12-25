import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {SpaceRef} from '@atproto/syntax'
import {Effect, Schema} from 'effect'
import {invoke} from './agent.ts'
import type {Account} from './at-auth.ts'
import {Attempt, InputError, Text, tables, type Row} from './records.ts'
import {buildStore} from './store.ts'

const spaceType = 'app.latentmemory.library'
const skey = 'personal'
const policy = {$type: 'com.atproto.personalspace.policy'}
const collection = 'app.latentmemory.entry'

const kinds = ['cards', 'questions', 'walks', 'assessments', 'receipts', 'resolutions'] as const
type Kind = typeof kinds[number]
const Walk = Schema.Struct({id: Text, attempts: Schema.NonEmptyArray(Attempt)})
const Page = Schema.Struct({
  records: Schema.Array(Schema.Struct({collection: Schema.Literal(collection), rkey: Text, value: Schema.Record(Schema.String, Schema.Unknown)})),
  cursor: Schema.optionalKey(Text),
})
type RecordView = typeof Page.Type['records'][number]
const readPage = Schema.decodeUnknownSync(Page)
const readKind = Schema.decodeUnknownSync(Schema.Literals(kinds))

function decodeEntry({rkey, value}: RecordView) {
  const {$type, kind: raw, ...data} = value
  const kind = readKind(raw)
  if ($type !== collection || rkey !== kind + '-' + data.id) throw new InputError('Unexpected Space record.')
  const strict = {onExcessProperty: 'error' as const}
  if (kind === 'walks') {
    const row = Schema.decodeUnknownSync(Walk, strict)(data)
    if (row.attempts.some(answer => answer.sessionId !== row.id)) throw new InputError('Walk identity mismatch.')
    return {kind, row}
  }
  const row = Schema.decodeUnknownSync(tables[kind], strict)(data)
  return {kind, row}
}

function failure(error: unknown) {
  return error instanceof InputError ? error : new InputError('Could not read the personal Space. Check connectivity and sign-in.')
}

class XrpcError extends InputError {
  readonly code: string
  constructor(status: number, code: string) {
    super(code === 'SpaceNotFound' ? 'No personal Space. Run lm-at setup to create one.' :
      'Personal Space request failed (HTTP ' + status + '). Check Spaces support and account permissions.', status)
    this.code = code
  }
}

// An OAuthSession signs with the DPoP key from its creation. Keep the
// agent bound to one DID, but pick up a new login's key on every tool call.
export function spaceAgent(restore: () => Promise<Account>) {
  return (command: string, args: unknown) => Effect.tryPromise({try: restore, catch: failure}).pipe(
    Effect.flatMap(account => space(account).dispatch(command, args)),
  )
}

export function space(account: Account) {
  const repo = account.did
  const ref = new SpaceRef(repo, spaceType, skey)
  const space = ref.toString()
  async function call(method: 'getSpace' | 'createSpace' | 'listRecords' | 'createRecord', data: Record<string, unknown>) {
    const write = method.startsWith('create')
    const query = write ? '' : '?' + new URLSearchParams(data as Record<string, string>)
    const response = await account.fetchHandler(('/xrpc/com.atproto.space.' + method + query) as `/${string}`, {
      signal: AbortSignal.timeout(20_000), redirect: 'error',
      ...(write && {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify(data)}),
    })
    const result = await response.json()
    if (!response.ok) throw new XrpcError(response.status, result?.error)
    return result
  }

  async function verify(create: boolean) {
    let result
    try { result = await call('getSpace', {space}) }
    catch (error) {
      if (!create || !(error instanceof XrpcError && error.code === 'SpaceNotFound')) throw error
      try { await call('createSpace', {spaceType, skey, policy}) }
      catch (race) {
        if (!(race instanceof XrpcError && race.code === 'SpaceAlreadyExists')) throw race
      }
      result = await call('getSpace', {space})
    }
    if (result?.space !== space || result?.policy?.$type !== policy.$type) {
      throw new InputError('Expected your own personal Space. Refusing to access a different or shared library.')
    }
    return {space}
  }

  async function list() {
    await verify(false)
    const rows: RecordView[] = []
    const seen = new Set<string>()
    let cursor: string | undefined
    do {
      const args = {space, repo, collection, limit: '100', ...(cursor && {cursor})}
      const page = readPage(await call('listRecords', args).catch(error => {
        if (!cursor && error instanceof XrpcError && error.code === 'RepoNotFound') return {records: []}
        throw error
      }))
      rows.push(...page.records)
      cursor = page.cursor
      if (cursor && seen.has(cursor)) throw new InputError('The Space repeated a page. Please retry.')
      if (cursor) seen.add(cursor)
    } while (cursor)
    return rows
  }

  async function publish({kind, row}: Change) {
    await verify(false)
    const rkey = kind + '-' + row.id
    try {
      const record = {$type: collection, kind, ...row}
      const result = await call('createRecord', {space, repo, collection, rkey, record, validate: false})
      if (!result?.cid || result.uri !== ref.recordUri(repo, collection, rkey).toString()) {
        throw new InputError('Unconfirmed Space write. Retry the same command.')
      }
      return true
    } catch (error) {
      if (error instanceof XrpcError && error.code === 'RecordAlreadyExists') return false
      throw error
    }
  }

  const dispatch = (command: string, args: unknown) => Effect.gen(function*() {
    // Race-safe retries re-read the winner, then repeat the same validation
    // against it. A conflicting question or assessment never overwrites data.
    for (let pass = 0; pass < 2; pass++) {
      const records = yield* Effect.tryPromise({try: list, catch: failure})
      const {value, change} = yield* project(records, command, args)
      if (!change || (yield* Effect.tryPromise({try: () => publish(change), catch: failure}))) return value
    }
    return yield* Effect.fail(new InputError('Conflicting record in the Space.'))
  })

  return {dispatch, open: (create: boolean) => Effect.tryPromise({try: () => verify(create), catch: failure})}
}

type Change = {kind: Exclude<Kind, 'walks'>, row: Row}

// Rebuild the query layer in memory for each call. A Space is authoritative
// across both CLI processes and long-lived MCP sessions. Only OAuth persists.
function project(rows: RecordView[], command: string, args: unknown) {
  return Effect.acquireUseRelease(
    Effect.try({try: () => new DatabaseSync(':memory:'), catch: failure}),
    db => Effect.gen(function*() {
      let change: Change | undefined
      const loaded = new Set<string>()
      const store = yield* Effect.try({
        try: () => {
          const store = buildStore(db, {
            // Use the same uniqueness keys as the SQLite constraints. Two agents
            // can submit the same question before either has seen the other.
            id: (...keys) => createHash('sha256').update(JSON.stringify(keys)).digest('hex'),
            publish(kind, row) {
              if (kind === 'attempts' || kind === 'replies' || loaded.has(kind + '-' + row.id)) return
              if (change) throw new InputError('Expected a single new record.')
              change = {kind, row}
            },
          })
          const entries = rows.map(decodeEntry)
          for (const {rkey} of rows) {
            if (loaded.has(rkey)) throw new InputError('Repeated record in Space.')
            loaded.add(rkey)
          }
          // Apply foreign-key dependencies first, irrespective of page order.
          for (const kind of kinds) {
            if (kind === 'walks') {
              const walks = entries.flatMap(entry => entry.kind === kind ? [entry.row] : [])
              walks.sort((a, b) => Date.parse(a.attempts[0].createdAt) - Date.parse(b.attempts[0].createdAt) ||
                a.id.localeCompare(b.id))
              for (const walk of walks) store.acceptWalk({attempts: walk.attempts})
              continue
            }
            const keys = Object.keys(tables[kind].fields)
            const insert = db.prepare('INSERT INTO ' + kind + ' (' + keys + ') VALUES (' + keys.map(() => '?') + ')')
            const records = entries.flatMap(entry => entry.kind === kind ? [entry.row] : [])
            records.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
            for (const record of records) insert.run(...keys.map(k => (record as Record<string, string>)[k]))
          }
          return store
        },
        catch: () => new InputError('Incomplete or invalid records in the personal Space. No changes made.'),
      })
      const value = yield* invoke(store, command, args)
      return {value, change}
    }),
    db => Effect.sync(() => db.close()),
  )
}
