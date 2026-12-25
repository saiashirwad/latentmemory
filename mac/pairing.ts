import type {DatabaseSync} from 'node:sqlite'
import {createHash, randomBytes, randomUUID} from 'node:crypto'

const digest = (key: string) => createHash('sha256').update(key).digest('hex')
const secret = () => randomBytes(32).toString('base64url')

// These tables live only in the private Mac database. The portable library
// contains no device identities, invites or credentials.
export function pairing(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS invites (
      id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, pairedAt TEXT NOT NULL, lastSeen TEXT
    ) STRICT;
  `)
  return {
    invite(server: string, now = Date.now()) {
      const code = secret()
      const id = randomUUID()
      db.prepare('DELETE FROM invites WHERE expires <= ?').run(now)
      db.prepare('INSERT INTO invites VALUES (?, ?, ?)').run(id, digest(code), now + 300_000)
      return {id, link: 'latentmemory://pair?' + new URLSearchParams({server, code})}
    },
    valid: (code: string) => !!db.prepare('SELECT 1 FROM invites WHERE digest = ? AND expires > ?').get(digest(code), Date.now()),
    cancel: (id: string) => db.prepare('DELETE FROM invites WHERE id = ?').run(id),
    redeem(code: string, now = Date.now()) {
      const used = db.prepare('DELETE FROM invites WHERE digest = ? AND expires > ? RETURNING id')
        .get(digest(code), now)
      if (!used) return
      const token = secret()
      db.prepare('INSERT INTO devices VALUES (?, ?, ?, NULL)').run(used.id, digest(token), new Date(now).toISOString())
      return token
    },
    authorize(token: string) {
      const result = db.prepare('UPDATE devices SET lastSeen = ? WHERE digest = ?')
        .run(new Date().toISOString(), digest(token))
      return result.changes === 1
    },
    list: () => db.prepare('SELECT id, pairedAt, lastSeen FROM devices ORDER BY pairedAt DESC').all(),
    revoke: (id: string) => db.prepare('DELETE FROM devices WHERE id = ?').run(id).changes === 1,
  }
}
