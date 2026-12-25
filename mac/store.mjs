import {randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'

export class InputError extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}

function text(value, key) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    throw new InputError(`Expected nonempty text for ${key}`)
  }
  return value
}

export function openStore(path) {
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
    FROM attempts GROUP BY sessionId ORDER BY lastAttempt DESC, max(rowid) DESC
  `)
  const byId = db.prepare('SELECT * FROM attempts WHERE id = ?')
  const feedback = db.prepare('SELECT * FROM assessments WHERE attemptId = ? ORDER BY rowid')

  return {
    close: () => db.close(),
    notebooks: () => db.prepare(`
      SELECT notebook AS name, count(*) AS count FROM cards GROUP BY notebook ORDER BY notebook
    `).all(),
    find({notebook, query = ''} = {}) {
      const cards = notebook == null
        ? db.prepare('SELECT * FROM cards ORDER BY rowid').all()
        : db.prepare('SELECT * FROM cards WHERE notebook = ? ORDER BY rowid').all(notebook)
      return query ? cards.filter(card => [card.prompt, card.context, card.notebook].some(
        part => part.toLowerCase().includes(query.toLowerCase())
      )) : cards
    },
    add({notebook = 'Inbox', prompt, context = ''}) {
      const name = text(notebook, 'notebook').trim()
      const question = text(prompt, 'prompt').trim()
      if (context !== '') text(context, 'context')
      db.prepare('INSERT INTO cards VALUES (?, ?, ?, ?, ?) ON CONFLICT(notebook, prompt) DO NOTHING')
        .run(randomUUID(), name, question, context, new Date().toISOString())
      const card = db.prepare('SELECT * FROM cards WHERE notebook = ? AND prompt = ?').get(name, question)
      if (card.context !== context) throw new InputError('This prompt already exists with different context')
      return card
    },
    accept(attempt) {
      const fields = ['id', 'sessionId', 'cardId', 'transcript', 'createdAt']
      if (!attempt || typeof attempt !== 'object' || Object.keys(attempt).length !== fields.length) {
        throw new InputError(`Expected only ${fields.join(', ')}`)
      }
      const values = fields.map(key => text(attempt[key], key))
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(attempt.createdAt)
          || !Number.isFinite(Date.parse(attempt.createdAt))) {
        throw new InputError('Expected an ISO 8601 timestamp with time zone')
      }
      if (!db.prepare('SELECT 1 FROM cards WHERE id = ?').get(attempt.cardId)) {
        throw new InputError('Unknown card', 404)
      }
      // A lost HTTP reply may cause the same insert again. Never overwrite an existing attempt.
      const result = db.prepare('INSERT INTO attempts VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING')
        .run(...values)
      if (!result.changes) {
        const existing = byId.get(attempt.id)
        if (fields.some(key => attempt[key] !== existing[key])) {
          throw new InputError('Attempt ID already has a different answer or metadata', 409)
        }
      }
      return {id: attempt.id}
    },
    sessions: () => sessions.all(),
    review({sessionId, cardId, pending = false} = {}) {
      if (!sessionId && !cardId && !pending) sessionId = sessions.get()?.sessionId
      const rows = db.prepare(`
        SELECT a.*, c.notebook, c.prompt, c.context FROM attempts a JOIN cards c ON c.id = a.cardId
        WHERE (? IS NULL OR a.sessionId = ?) AND (? IS NULL OR a.cardId = ?)
          AND (? = 0 OR NOT EXISTS(SELECT 1 FROM assessments WHERE attemptId = a.id))
        ORDER BY julianday(a.createdAt), a.rowid
      `).all(sessionId ?? null, sessionId ?? null, cardId ?? null, cardId ?? null, Number(pending))
      return rows.map(row => ({...row, assessments: feedback.all(row.id)}))
    },
    assess({attemptId, feedback}) {
      if (!byId.get(text(attemptId, 'attemptId'))) throw new InputError('Unknown attempt')
      return db.prepare('INSERT INTO assessments VALUES (?, ?, ?, ?) RETURNING *')
        .get(randomUUID(), attemptId, text(feedback, 'feedback'), new Date().toISOString())
    },
  }
}
