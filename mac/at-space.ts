import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {LoginError} from './personal-oauth.ts'
import {personalSpace, SpaceError, type SpaceRecord} from './personal-space.ts'
import {Effect, Schema} from 'effect'
import {invoke} from './agent.ts'
import {library, type Account} from './at-auth.ts'
import {Attempt, InputError, Text, tables, type Row} from './records.ts'
import {buildStore} from './store.ts'

const {collection} = library
const kinds = ['cards', 'questions', 'walks', 'assessments', 'receipts', 'resolutions'] as const
type Kind = typeof kinds[number]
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
    return new InputError(error.code === 'SpaceNotFound' ? 'No personal Space. Run lm setup to create one.' : error.message)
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

  function publish({kind, row}: Change) {
    return app.create(kind + '-' + row.id, {kind, ...row}).pipe(
      Effect.matchEffect({
        onSuccess: () => Effect.succeed(true),
        onFailure: error => error.code === 'RecordAlreadyExists' ? Effect.succeed(false) : Effect.fail(failure(error)),
      }),
    )
  }

  const dispatch = (command: string, args: unknown) => Effect.gen(function*() {
    // Race-safe retries re-read the winner, then repeat the same validation
    // against it. A conflicting question or assessment never overwrites data.
    for (let pass = 0; pass < 2; pass++) {
      const records = yield* app.list().pipe(Effect.mapError(failure))
      const {value, change} = yield* project(records, command, args)
      if (!change || (yield* publish(change))) return value
    }
    return yield* Effect.fail(new InputError('Conflicting record in the Space.'))
  })

  return {dispatch, open: (create: boolean) => app.open(create).pipe(Effect.mapError(failure))}
}

type Change = {kind: Exclude<Kind, 'walks'>, row: Row}

// Rebuild the query layer in memory for each call. A Space is authoritative
// across both CLI processes and long-lived MCP sessions. Only OAuth persists.
function project(rows: SpaceRecord[], command: string, args: unknown) {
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
              if (loaded.has(kind + '-' + row.id)) return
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
        },
        catch: () => new InputError('Incomplete or invalid records in the personal Space. No changes made.'),
      })
      const value = yield* invoke(store, command, args)
      return {value, change}
    }),
    db => Effect.sync(() => db.close()),
  )
}
