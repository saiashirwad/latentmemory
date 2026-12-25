import {randomUUID} from 'node:crypto'
import {pairing} from './pairing.ts'
import {DatabaseSync} from 'node:sqlite'

import {Schema} from 'effect'
import {handoff} from './handoff.ts'
import {library} from './library.ts'
import {Attempt, InputError, type Card, type Assessment, type Question} from './records.ts'

type Page = {limit?: number, offset?: number, threadId?: string}
type Search = Page & {notebook?: string, query?: string}
type Review = Page & {sessionId?: string, cardId?: string, pending?: boolean}

type Reply = typeof Attempt.Type & Omit<typeof Question.Type, 'id' | 'createdAt'> & {readAt: string | null}
type Evaluation = typeof Attempt.Type & Pick<typeof Card.Type, 'notebook' | 'prompt' | 'context'>

export type Store = ReturnType<typeof openStore>

function text(value: string, key: string) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new InputError(`Expected nonempty text for ${key}`)
  }
  return value
}

export function openStore(path: string) {
  const db = new DatabaseSync(path, {timeout: 5000})
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS cards (
      id TEXT PRIMARY KEY,
      notebook TEXT NOT NULL,
      prompt TEXT NOT NULL,
      context TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      UNIQUE (notebook, prompt)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      sessionId TEXT NOT NULL,
      cardId TEXT NOT NULL REFERENCES cards(id),
      transcript TEXT NOT NULL,
      createdAt TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS bySession ON attempts(sessionId);
    CREATE INDEX IF NOT EXISTS byCard ON attempts(cardId);
    CREATE TABLE IF NOT EXISTS assessments (
      id TEXT PRIMARY KEY,
      attemptId TEXT NOT NULL REFERENCES attempts(id),
      feedback TEXT NOT NULL,
      createdAt TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS byAttempt ON assessments(attemptId);
  `)
  const sessions = db.prepare(`
    SELECT sessionId, count(*) AS total, max(datetime(createdAt, 'subsec')) AS lastAttempt,
      sum(NOT EXISTS(SELECT 1 FROM assessments WHERE attemptId = attempts.id)) AS pending
    FROM attempts GROUP BY sessionId ORDER BY lastAttempt DESC, max(rowid) DESC LIMIT ? OFFSET ?
  `)
  const byId = db.prepare('SELECT * FROM attempts WHERE id = ?')
  const feedback = db.prepare('SELECT * FROM assessments WHERE attemptId = ? ORDER BY rowid')

  const archive = library(db)
  const {ask, questions, markRead, resolve} = handoff(db, archive)
  return {
    ask, markRead, resolve,
    library: archive,
    pairing: pairing(db),
    close: () => db.close(),
    notebooks: () => db.prepare(`
      SELECT notebook AS name, count(*) AS count FROM (
        SELECT notebook FROM cards UNION ALL SELECT notebook FROM questions
      ) GROUP BY notebook ORDER BY notebook
    `).all(),
    // The phone gets presentation content only. A recall card’s context
    // can contain the solution or the agent’s private grading notes.
    cardsForSync(notebook: string) {
      const cards = db.prepare(`
        SELECT id, notebook, prompt, '' AS context, createdAt FROM cards WHERE notebook = ? ORDER BY rowid
      `).all(notebook)
      const asks = questions('notebook', notebook).map(({coveredBy, ...q}) => ({...q, context: ''}))
      return [...cards, ...asks]
    },
    find({notebook, threadId, query = '', limit, offset = 0}: Search = {}) {
      const cards = threadId !== undefined
        ? questions('threadId', threadId).filter(q => notebook == null || q.notebook === notebook)
        : db.prepare('SELECT * FROM cards WHERE (? IS NULL OR notebook = ?) ORDER BY rowid')
          .all(notebook ?? null, notebook ?? null)
      const needle = query.toLowerCase()
      const matches = needle ? cards.filter((card: Record<string, unknown>) =>
        [card.prompt, card.context, card.notebook, card.quote, card.reason, card.brief]
          .some(part => typeof part === 'string' && part.toLowerCase().includes(needle))) : cards
      return matches.slice(offset, limit === undefined ? undefined : offset + limit)
    },
    add({notebook = 'Inbox', prompt, context = ''}: {notebook?: string, prompt: string, context?: string}) {
      const name = text(notebook, 'notebook').trim()
      const question = text(prompt, 'prompt').trim()
      if (context !== '') text(context, 'context')
      db.prepare('INSERT INTO cards VALUES (?, ?, ?, ?, ?) ON CONFLICT(notebook, prompt) DO NOTHING')
        .run(randomUUID(), name, question, context, new Date().toISOString())
      const card = db.prepare('SELECT * FROM cards WHERE notebook = ? AND prompt = ?').get(name, question) as typeof Card.Type
      if (card.context !== context) throw new InputError('This prompt already exists with different context')
      archive.write('cards', card)
      return card
    },
    accept(input: unknown) {
      const attempt = Schema.decodeUnknownOption(Attempt, {onExcessProperty: 'error'})(input)
      if (attempt._tag === 'None') throw new InputError('Expected id, sessionId, cardId, transcript and an ISO 8601 createdAt')
      const {id, sessionId, cardId, transcript, createdAt} = attempt.value
      const oneOff = !!db.prepare('SELECT 1 FROM questions WHERE id = ?').get(cardId)
      if (!oneOff && !db.prepare('SELECT 1 FROM cards WHERE id = ?').get(cardId)) throw new InputError('Unknown card', 404)
      const table = oneOff ? 'replies' : 'attempts'
      const other = oneOff ? 'attempts' : 'replies'
      if (db.prepare(`SELECT 1 FROM ${other} WHERE id = ?`).get(id)) {
        throw new InputError('Attempt ID already has a different answer or metadata', 409)
      }
      // A retry repairs the file too, even if the previous process died after SQLite committed.
      const result = db.prepare(`INSERT INTO ${table} VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`)
        .run(id, sessionId, cardId, transcript, createdAt)
      if (!result.changes) {
        const existing = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)!
        if (Object.entries(attempt.value).some(([key, value]) => value !== existing[key])) {
          throw new InputError('Attempt ID already has a different answer or metadata', 409)
        }
      }
      archive.write(table, attempt.value)
      return {id}
    },
    sessions({threadId, limit = -1, offset = 0}: Page = {}) {
      if (threadId === undefined) return sessions.all(limit, offset)
      return db.prepare(`
        SELECT sessionId, count(*) AS total, max(datetime(createdAt, 'subsec')) AS lastAttempt,
          sum(readAt IS NULL) AS pending
        FROM threadReplies WHERE threadId = ? GROUP BY sessionId
        ORDER BY lastAttempt DESC, max(sequence) DESC LIMIT ? OFFSET ?
      `).all(threadId, limit, offset)
    },
    review({threadId, sessionId, cardId, pending = false, limit = -1, offset = 0}: Review = {}) {
      if (threadId !== undefined) {
        return db.prepare(`
          SELECT * FROM threadReplies WHERE threadId = ?
            AND (? IS NULL OR sessionId = ?) AND (? IS NULL OR cardId = ?)
            AND (? = 0 OR readAt IS NULL)
          ORDER BY julianday(createdAt), sequence LIMIT ? OFFSET ?
        `).all(threadId, sessionId ?? null, sessionId ?? null, cardId ?? null, cardId ?? null, Number(pending), limit, offset)
          .map(({sequence, ...reply}) => reply as Reply)
      }
      if (!sessionId && !cardId && !pending) sessionId = sessions.get(1, 0)?.sessionId as string | undefined
      const rows = db.prepare(`
        SELECT a.*, c.notebook, c.prompt, c.context FROM attempts a JOIN cards c ON c.id = a.cardId
        WHERE (? IS NULL OR a.sessionId = ?) AND (? IS NULL OR a.cardId = ?)
          AND (? = 0 OR NOT EXISTS(SELECT 1 FROM assessments WHERE attemptId = a.id))
        ORDER BY julianday(a.createdAt), a.rowid LIMIT ? OFFSET ?
      `).all(sessionId ?? null, sessionId ?? null, cardId ?? null, cardId ?? null, Number(pending), limit, offset)
      return rows.map(row => ({...row as Evaluation, assessments: feedback.all(row.id) as typeof Assessment.Type[]}))
    },
    assess({attemptId, feedback}: {attemptId: string, feedback: string}) {
      if (!byId.get(text(attemptId, 'attemptId'))) throw new InputError('Unknown attempt')
      db.prepare(`
        INSERT INTO assessments SELECT ?, ?, ?, ?
        WHERE NOT EXISTS (SELECT 1 FROM assessments WHERE attemptId = ? AND feedback = ?)
      `).run(randomUUID(), attemptId, text(feedback, 'feedback'), new Date().toISOString(), attemptId, feedback)
      const saved = db.prepare('SELECT * FROM assessments WHERE attemptId = ? AND feedback = ?').get(attemptId, feedback) as typeof Assessment.Type
      archive.write('assessments', saved)
      return saved
    },
  }
}
