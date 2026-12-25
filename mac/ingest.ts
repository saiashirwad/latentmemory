import type {DatabaseSync} from 'node:sqlite'
import {Schema} from 'effect'
import type {library} from './library.ts'
import {Attempt, InputError} from './records.ts'

const Walk = Schema.Struct({attempts: Schema.Array(Attempt)})
const decode = Schema.decodeUnknownOption(Walk, {onExcessProperty: 'error'})

export function ingest(db: DatabaseSync, archive: ReturnType<typeof library>) {
  const question = db.prepare('SELECT 1 FROM questions WHERE id = ?')
  const card = db.prepare('SELECT 1 FROM cards WHERE id = ?')

  function writer(table: 'attempts' | 'replies') {
    const insert = db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?, ?, ?)`)
    const existing = db.prepare(`SELECT * FROM ${table} WHERE id = ?`)
    return {table, insert, existing}
  }
  const recall = writer('attempts')
  const handoff = writer('replies')

  function record(row: typeof Attempt.Type, legacy: boolean) {
    const {id, sessionId, cardId, transcript, createdAt} = row
    const oneOff = !!question.get(cardId)
    if (legacy && oneOff) throw new InputError('Send the complete walk to /v1/walks', 409)
    if (!oneOff && !card.get(cardId)) throw new InputError('Unknown card', legacy ? 404 : 422)
    const target = oneOff ? handoff : recall
    const other = oneOff ? recall : handoff
    const prior = target.existing.get(id)
    if (other.existing.get(id) || (prior && Object.entries(row).some(([key, value]) => value !== prior[key]))) {
      throw new InputError('Attempt ID already has a different answer or metadata', 409)
    }
    if (!prior) target.insert.run(id, sessionId, cardId, transcript, createdAt)
    return {table: target.table, row}
  }

  // Read and validate the entire request before taking a write lock. A dropped
  // connection or conflict in a later answer can never expose an earlier one.
  function commit(input: unknown, legacy: boolean) {
    const walk = decode(input)
    if (walk._tag === 'None' || !walk.value.attempts.length) throw new InputError('Expected a nonempty walk of valid answers')
    const {attempts} = walk.value
    const ids = attempts.map(row => row.id)
    if (new Set(ids).size !== ids.length) throw new InputError('Each answer needs a distinct ID')
    for (const row of attempts) {
      if (row.sessionId !== attempts[0].sessionId) throw new InputError('Send one walk at a time')
      if (Buffer.byteLength(JSON.stringify(row)) > 4 * 1024 * 1024) throw new InputError('Answer exceeds 4 MiB', 413)
    }

    db.exec('BEGIN IMMEDIATE')
    let rows
    try {
      rows = attempts.map(row => record(row, legacy))
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    // The agent sees the complete transaction. A retry repairs every file if
    // export failed or an acknowledgement was lost after SQLite committed.
    for (const {table, row} of rows) archive.write(table, row)
    return {ids}
  }

  return {
    acceptWalk: (input: unknown) => commit(input, false),
    accept(input: unknown) {
      const {ids} = commit({attempts: [input]}, true)
      return {id: ids[0]}
    },
  }
}
