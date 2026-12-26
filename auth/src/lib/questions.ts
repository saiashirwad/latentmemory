import {SpaceRef, ensureValidNsid, ensureValidRecordKey} from '@atproto/syntax'
import type {OAuthSession} from '@atproto/oauth-client-browser'
import {library, SpaceError, spaceRequest, verifySpace} from '../../space.ts'

export type Question = {
  id: string, cid: string, topic: string, text: string, deferred: boolean,
  quote?: string, reason?: string, brief?: string,
}
export type Snapshot = {items: Question[], version: string, checked: number}
export type Draft = {question: Question, id: string, createdAt: string, transcript: string}
export type Walk = {id: string, drafts: Draft[]}

type Entry = {rkey: string, cid: string, collection: string, value?: Record<string, unknown>}
const {collection, spaceType, skey} = library
const text = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && !value.includes('\0')

export function isQuestion(q: Question) {
  return q && text(q.id) && !q.id.startsWith('demo-') && text(q.cid) && text(q.topic) && text(q.text)
    && typeof q.deferred === 'boolean' && [q.quote, q.reason, q.brief].every(v => v === undefined || typeof v === 'string')
}

// Only project learner-visible prompts. Never copy a raw Space record to storage.
function project(rows: Entry[]) {
  const prompts = new Map<string, Question>()
  const done = new Set<string>()
  for (const {rkey, cid, value} of rows) {
    if (!value || value.$type !== collection || !text(value.id) || rkey !== value.kind + '-' + value.id) {
      throw new Error('Unexpected Space record')
    }
    const {kind, id} = value
    if (kind === 'cards' || kind === 'questions') {
      const q = {
        id, cid, topic: value.notebook, text: value.prompt, deferred: kind === 'questions',
        ...(kind === 'questions' && {quote: value.quote, reason: value.reason, brief: value.brief}),
      } as Question
      if (!isQuestion(q) || prompts.has(id)) throw new Error('Invalid question')
      prompts.set(id, q)
    } else if (kind === 'walks') {
      if (!Array.isArray(value.attempts)) throw new Error('Invalid walk')
      for (const attempt of value.attempts) done.add(attempt.cardId)
    } else if (kind === 'resolutions') done.add(id)
  }
  return [...prompts.values()].filter(q => !q.deferred || !done.has(q.id))
    .sort((a, b) => a.topic.localeCompare(b.topic) || a.id.localeCompare(b.id))
}

// A compact fingerprint lets most refreshes skip all record bodies, including
// long transcripts. Feedback and read receipts cannot change the question list.
async function version(rows: Entry[]) {
  const index = rows.filter(row => /^(cards|questions|walks|resolutions)-/.test(row.rkey))
    .map(row => [row.rkey, row.cid]).sort(([a], [b]) => a.localeCompare(b))
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(index)))
  return btoa(String.fromCharCode(...new Uint8Array(bytes)))
}

export function personalLibrary(account: OAuthSession, signal: AbortSignal) {
  ensureValidNsid(spaceType)
  ensureValidRecordKey(skey)
  const ref = new SpaceRef(account.did, spaceType, skey)
  const space = ref.toString()
  const target = {space, repo: account.did, collection}
  const call = spaceRequest(account, signal)
  const open = (create = false) => verifySpace(call, space, library, create)

  async function list(indexOnly: boolean) {
    const rows: Entry[] = []
    const seen = new Set<string>()
    const keys = new Set<string>()
    let cursor: string | undefined
    do {
      const page = await call('listRecords', {
        ...target, limit: indexOnly ? '1000' : '100', ...(indexOnly && {excludeValues: 'true'}), ...(cursor && {cursor}),
      }).catch(error => {
        if (!cursor && error instanceof SpaceError && error.code === 'RepoNotFound') return {records: []}
        throw error
      })
      for (const row of page.records) {
        if (row.collection !== collection || !text(row.rkey) || !text(row.cid) || keys.has(row.rkey)) {
          throw new Error('Invalid Space listing')
        }
        keys.add(row.rkey)
        rows.push(row)
      }
      cursor = page.cursor
      if (cursor && (typeof cursor !== 'string' || seen.has(cursor))) throw new Error('Repeated page')
      if (cursor) seen.add(cursor)
    } while (cursor)
    return rows
  }

  async function questions(previous?: Snapshot, create = false): Promise<Snapshot> {
    await open(create)
    if (previous && await version(await list(true)) === previous.version) {
      return {...previous, checked: Date.now()}
    }
    const rows = await list(false)
    return {items: project(rows), version: await version(rows), checked: Date.now()}
  }

  // Same atomic batch as iOS. Stable walk and attempt IDs make a lost response
  // recoverable without creating a second walk or overwriting another writer.
  async function finish(walk: Walk): Promise<Snapshot> {
    ensureValidNsid(collection)
    const rkey = 'walks-' + walk.id
    const uri = ref.recordUri(account.did, collection, rkey).toString()
    const attempts = walk.drafts.map(({question, id, createdAt, transcript}) => ({
      id, sessionId: walk.id, cardId: question.id, createdAt, transcript,
    }))
    const record = {$type: collection, kind: 'walks', id: walk.id, attempts}
    if (!attempts.length || attempts.some(a => !text(a.transcript)) ||
        new TextEncoder().encode(JSON.stringify(record)).length > 960 * 1024) {
      throw new SpaceError('Size', 'Check your answer text. A walk can be up to 960 KiB.')
    }
    async function confirm() {
      const prior = await call('getRecord', {...target, rkey})
      const value = prior.value
      if (prior.uri !== uri || value?.$type !== collection || value.kind !== 'walks' || value.id !== walk.id ||
          !Array.isArray(value.attempts) || value.attempts.length !== attempts.length ||
          !attempts.every((a, i) => Object.entries(a).every(([k, v]) => value.attempts[i]?.[k] === v))) {
        throw new SpaceError('Conflict', 'A different walk already has this ID. Your answers are still on this device.')
      }
    }
    await open()
    const rows = await list(false)
    const items = project(rows)
    if (rows.some(row => row.rkey === rkey)) {
      await confirm()
      return {items, version: await version(rows), checked: Date.now()}
    }
    const live = new Map(items.map(q => [q.id, q]))
    for (const {question} of walk.drafts) {
      const source = live.get(question.id)
      if (!source || source.cid !== question.cid || source.text !== question.text) {
        throw new SpaceError('Changed', 'A question changed or closed. Copy your reply and clear that draft to continue.')
      }
    }
    signal.throwIfAborted()
    try {
      const ack = await call('createRecord', {...target, rkey, record, validate: false})
      if (ack.uri !== uri || !text(ack.cid)) throw new Error('Unconfirmed walk')
      rows.push({collection, rkey, cid: ack.cid})
    } catch (error) {
      if (!(error instanceof SpaceError && error.code === 'RecordAlreadyExists')) throw error
      await confirm()
      return questions()
    }
    const answered = new Set(attempts.map(a => a.cardId))
    return {
      items: items.filter(q => !q.deferred || !answered.has(q.id)),
      version: await version(rows), checked: Date.now(),
    }
  }
  return {questions, finish}
}
