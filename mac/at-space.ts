import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {LoginError} from './personal-oauth.ts'
import {personalSpace, SpaceError, type SpaceRecord} from './personal-space.ts'
import {Effect, Schema} from 'effect'
import {invoke} from './agent.ts'
import {library, type Account} from './at-auth.ts'
import {Attempt, InputError, Text, tables, type Row, type Table} from './records.ts'
import {buildStore} from './store.ts'

const {collection} = library
const kinds = ['cards', 'questions', 'walks', 'assessments', 'receipts', 'resolutions'] as const
const Walk = Schema.Struct({id: Text, attempts: Schema.NonEmptyArray(Attempt)})
const readKind = Schema.decodeUnknownSync(Schema.Literals(kinds))

function decodeEntry({rkey, value}: SpaceRecord) {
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
  if (error instanceof LoginError) return new InputError(error.message)
  if (error instanceof SpaceError) {
    if (error.code === 'SpaceNotFound') return new InputError('No personal Space. Run lm setup to create one.')
    if (error.code === 'RecordAlreadyExists') return new InputError('Conflicting record in the Space.')
    return new InputError(error.message)
  }
  return error instanceof InputError ? error : new InputError('Could not read the personal Space. Check connectivity and sign-in.')
}

// A long-running MCP instance remains bound to the account at startup.
export function spaceAgent(restore: () => Promise<Account>) {
  return (command: string, args: unknown) => Effect.tryPromise({try: restore, catch: failure}).pipe(
    Effect.flatMap(account => space(account).dispatch(command, args)),
  )
}

export function space(account: Account) {
  const app = personalSpace(account, library)

  // Only a concurrent create merits a retry. Read and validate the winner
  // before deciding whether the same request is already satisfied.
  const collision = (error: SpaceError | InputError) =>
    error instanceof SpaceError && error.code === 'RecordAlreadyExists'

  const dispatch = Effect.fnUntraced(function*(command: string, args: unknown) {
    const records = yield* app.list().pipe(Effect.mapError(failure))
    const {value, change} = yield* project(records, command, args)
    if (change) {
      const {kind, row} = change
      yield* app.create(kind + '-' + row.id, {kind, ...row})
    }
    return value
  }, Effect.retry({times: 1, while: collision}), Effect.mapError(failure))

  return {dispatch, open: (create: boolean) => app.open(create).pipe(Effect.mapError(failure))}
}

type Change = {kind: Table, row: Row}

// Close SQLite before publication, including when the next step is a retry.
const project = Effect.fnUntraced(function*(rows: SpaceRecord[], command: string, args: unknown) {
  const db = yield* Effect.acquireDisposable(Effect.try({try: () => new DatabaseSync(':memory:'), catch: failure}))
  let change: Change | undefined
  const store = yield* Effect.try({
    try: () => load(db, rows, next => {
      if (change) throw new InputError('Expected a single new record.')
      change = next
    }),
    catch: () => new InputError('Incomplete or invalid records in the personal Space. No changes made.'),
  })
  const value = yield* invoke(store, command, args)
  return {value, change}
}, Effect.scoped)

// Rebuild from the authoritative Space on every call, even for long-lived agents.
function load(db: DatabaseSync, rows: SpaceRecord[], stage: (change: Change) => void) {
  const loaded = new Set(rows.map(row => row.rkey))
  if (loaded.size !== rows.length) throw new InputError('Repeated record in Space.')
  const store = buildStore(db, {
    // Deterministic IDs use the same uniqueness keys as the SQLite constraints.
    id: (...keys) => createHash('sha256').update(JSON.stringify(keys)).digest('hex'),
    publish(kind, row) {
      if (!loaded.has(kind + '-' + row.id)) stage({kind, row})
    },
  })
  const entries = rows.map(decodeEntry)
  // Apply foreign-key dependencies first, irrespective of page order.
  for (const kind of kinds) {
    if (kind === 'walks') {
      const walks = entries.flatMap(entry => entry.kind === kind ? [entry.row] : [])
      walks.sort((a, b) => Date.parse(a.attempts[0].createdAt) - Date.parse(b.attempts[0].createdAt) ||
        a.id.localeCompare(b.id))
      const question = db.prepare('SELECT 1 FROM questions WHERE id = ?')
      const replies = db.prepare('INSERT INTO replies VALUES (?, ?, ?, ?, ?)')
      const attempts = db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?)')
      for (const walk of walks) {
        for (const {id, sessionId, cardId, transcript, createdAt} of walk.attempts) {
          const insert = question.get(cardId) ? replies : attempts
          insert.run(id, sessionId, cardId, transcript, createdAt)
        }
      }
      continue
    }
    const keys = Object.keys(tables[kind].fields)
    const insert = db.prepare('INSERT INTO ' + kind + ' (' + keys + ') VALUES (' + keys.map(() => '?') + ')')
    const records = entries.flatMap(entry => entry.kind === kind ? [entry.row] : [])
    records.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    for (const record of records) insert.run(...keys.map(k => (record as Record<string, string>)[k] ?? null))
  }
  return store
}
