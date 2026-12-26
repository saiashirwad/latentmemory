import type {DatabaseSync} from 'node:sqlite'
import {Schema} from 'effect'
import {withStudy, type Publish, InputError, Question, type Receipt, type Resolution} from './records.ts'

type Ask = Omit<typeof Question.Type, 'id' | 'createdAt' | 'notebook' | 'brief'> & {
  notebook?: string, brief?: string
}

type Status = typeof Question.Type & {readAt: string | null, coveredBy: string | null, resolved: number}

// Recall and one-off questions share a wire format. Keep their records
// separate so a default review never crosses threads.
export function handoff(db: DatabaseSync, publish: Publish, id: (...parts: string[]) => string) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS questions (
      id TEXT PRIMARY KEY, createdAt TEXT NOT NULL, notebook TEXT NOT NULL,
      threadId TEXT NOT NULL, prompt TEXT NOT NULL, quote TEXT NOT NULL,
      reason TEXT NOT NULL, brief TEXT NOT NULL, hint TEXT, answer TEXT,
      UNIQUE (threadId, notebook, prompt)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS replies (
      id TEXT PRIMARY KEY, sessionId TEXT NOT NULL, cardId TEXT NOT NULL REFERENCES questions(id),
      transcript TEXT NOT NULL, createdAt TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS repliesByQuestion ON replies(cardId);
    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY REFERENCES replies(id), createdAt TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS resolutions (
      id TEXT PRIMARY KEY REFERENCES questions(id), createdAt TEXT NOT NULL,
      attemptId TEXT NOT NULL REFERENCES replies(id)
    ) STRICT;

    -- Apply the same integrity checks on import as on a live write.
    CREATE TRIGGER IF NOT EXISTS sameThread BEFORE INSERT ON resolutions
    WHEN NOT EXISTS (
      SELECT 1 FROM replies r JOIN questions source ON source.id = r.cardId
      JOIN questions target ON target.id = NEW.id AND target.threadId = source.threadId
      WHERE r.id = NEW.attemptId AND source.id != target.id
    ) BEGIN SELECT RAISE(ABORT, 'Invalid question resolution'); END;

    CREATE TEMP VIEW questionStatus AS
      SELECT q.*, x.attemptId AS coveredBy,
        (x.id IS NOT NULL OR count(r.id) > 0) AS resolved,
        CASE WHEN count(r.id) = count(ack.id) THEN max(ack.createdAt) END AS readAt
      FROM questions q LEFT JOIN resolutions x ON x.id = q.id
      LEFT JOIN replies r ON r.cardId = q.id LEFT JOIN receipts ack ON ack.id = r.id
      GROUP BY q.id;

    CREATE TEMP VIEW threadReplies AS
      SELECT r.*, q.threadId, q.notebook, q.prompt, q.quote, q.reason, q.brief, q.hint, q.answer,
        ack.createdAt AS readAt, r.rowid AS sequence
      FROM replies r JOIN questions q ON q.id = r.cardId
      LEFT JOIN receipts ack ON ack.id = r.id;
  `)

  // IDs are shared on the wire. Enforce that across both namespaces even
  // for concurrent writers and records restored from different snapshots.
  for (const [left, right] of [['cards', 'questions'], ['attempts', 'replies']]) {
    for (const [table, other] of [[left, right], [right, left]]) {
      db.exec(`
        CREATE TRIGGER IF NOT EXISTS distinct_${table} BEFORE INSERT ON ${table}
        WHEN EXISTS(SELECT 1 FROM ${other} WHERE id = NEW.id)
        BEGIN SELECT RAISE(ABORT, 'Record ID is already in use'); END;
      `)
    }
  }

  const source = db.prepare('SELECT cardId FROM threadReplies WHERE id = ? AND threadId = ?')
  function requireReply(threadId: string, attemptId: string) {
    const reply = source.get(attemptId, threadId)
    if (!reply) throw new InputError('Unknown reply in this thread')
    return reply
  }

  return {
    ask({notebook = 'Inbox', prompt, quote, threadId, reason, brief = '', ...study}: Ask) {
      const q = Schema.decodeUnknownSync(Question)({
        id: id('questions', threadId, notebook.trim(), prompt.trim()), createdAt: new Date().toISOString(), notebook: notebook.trim(),
        threadId, prompt: prompt.trim(), quote, reason, brief, ...study,
      })
      db.prepare(`
        INSERT INTO questions VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(threadId, notebook, prompt) DO NOTHING
      `).run(q.id, q.createdAt, q.notebook, q.threadId, q.prompt, q.quote, q.reason, q.brief, q.hint ?? null, q.answer ?? null)
      const saved = withStudy(db.prepare('SELECT * FROM questions WHERE threadId = ? AND notebook = ? AND prompt = ?')
        .get(q.threadId, q.notebook, q.prompt)!) as typeof Question.Type
      if (saved.quote !== quote || saved.reason !== reason || saved.brief !== brief ||
          saved.hint !== q.hint || saved.answer !== q.answer) {
        throw new InputError('This question already exists in this thread with different background')
      }
      publish('questions', saved)
      return saved
    },
    questions(threadId: string) {
      const rows = db.prepare(`SELECT * FROM questionStatus WHERE threadId = ? ORDER BY createdAt, id`).all(threadId) as Status[]
      return rows.map(({resolved, ...q}) => ({...q, resolved: Boolean(resolved)}))
    },
    markRead({threadId, attemptId}: {threadId: string, attemptId: string}) {
      requireReply(threadId, attemptId)
      db.prepare('INSERT INTO receipts VALUES (?, ?) ON CONFLICT DO NOTHING').run(attemptId, new Date().toISOString())
      const saved = db.prepare('SELECT * FROM receipts WHERE id = ?').get(attemptId) as typeof Receipt.Type
      publish('receipts', saved)
      return {attemptId, readAt: saved.createdAt}
    },
    resolve({threadId, cardId, attemptId}: {threadId: string, cardId: string, attemptId: string}) {
      const reply = requireReply(threadId, attemptId)
      if (reply.cardId === cardId) throw new InputError('Choose a different question this reply covers')
      db.prepare(`
        INSERT INTO resolutions SELECT id, ?, ? FROM questionStatus
        WHERE id = ? AND threadId = ? AND resolved = 0
      `).run(new Date().toISOString(), attemptId, cardId, threadId)
      const saved = db.prepare('SELECT * FROM resolutions WHERE id = ? AND attemptId = ?')
        .get(cardId, attemptId) as typeof Resolution.Type | undefined
      if (!saved) throw new InputError('Choose an open question in this thread')
      publish('resolutions', saved)
      return {cardId, attemptId, resolved: true}
    },
  }
}
