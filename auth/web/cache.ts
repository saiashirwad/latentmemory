import {isQuestion, type Snapshot, type Walk} from './questions.ts'

type LocalWalk = Walk & {queued: boolean}

export const newWalk = (): Walk => ({id: crypto.randomUUID(), drafts: []})

function decodeWalk(data: string | null): LocalWalk | undefined {
  if (!data) return
  try {
    const saved: LocalWalk = JSON.parse(data)
    const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
    if (uuid.test(saved.id) && (saved.queued === undefined || typeof saved.queued === 'boolean') &&
        Array.isArray(saved.drafts) && saved.drafts.length && saved.drafts.every(d =>
      isQuestion(d.question) && uuid.test(d.id) && typeof d.transcript === 'string' &&
      typeof d.createdAt === 'string' && Number.isFinite(Date.parse(d.createdAt)))) return saved
  } catch { /* Don't overwrite an unreadable walk. */ }
}

// The OAuth session supplies the DID. Never select an account from cached data.
export function storageFor(did: string) {
  const questions = 'lm:questions:1:' + did
  const prefix = 'lm:walk:2:' + did + '/'
  const tabDraft = 'lm:walk:1:' + did
  // Refuse a stale editor's write if another tab has edited, finished or
  // synced the same walk since we opened it.
  const originals = new WeakMap<Walk, string>()

  function forgetQuestions() {
    try { localStorage.removeItem(questions) } catch { /* Browser storage unavailable. */ }
  }

  function readQuestions(): Snapshot | undefined {
    try {
      const saved: Snapshot = JSON.parse(localStorage.getItem(questions) ?? 'null')
      if (!saved) return
      const age = Date.now() - saved.checked
      if (age >= 0 && age < 7 * 86_400_000 && typeof saved.version === 'string' &&
          Array.isArray(saved.items) && saved.items.every(isQuestion)) return saved
    } catch { /* Missing, corrupt or disabled storage. */ }
    forgetQuestions()
  }

  function rememberQuestions(snapshot: Snapshot) {
    try { localStorage.setItem(questions, JSON.stringify(snapshot)) }
    catch { forgetQuestions() }
  }

  // A single setItem moves a draft to the outbox. Each completed walk has
  // its own key, so an acknowledgement never deletes a newer walk.
  function save(walk: Walk, queued: boolean) {
    const key = prefix + walk.id
    const data = JSON.stringify({...walk, queued})
    try { localStorage.setItem(key, data) }
    catch {
      // Prompts are replaceable. Unsent replies take priority under quota.
      forgetQuestions()
      localStorage.setItem(key, data)
    }
    originals.set(walk, data)
  }

  function walks() {
    const result: LocalWalk[] = []
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(prefix)) continue
        const data = localStorage.getItem(key)
        const entry = decodeWalk(data)
        if (data && entry && key === prefix + entry.id) {
          originals.set(entry, data)
          result.push(entry)
        }
      }
    } catch { /* The editor can still be used to compose and copy text. */ }
    return result.sort((a, b) => a.drafts[0].createdAt.localeCompare(b.drafts[0].createdAt))
  }

  function readWalk(): Walk {
    // A tab opened before durable storage was deployed may still have text.
    try {
      const draft = decodeWalk(sessionStorage.getItem(tabDraft))
      if (draft && !localStorage.getItem(prefix + draft.id)) save(draft, false)
      sessionStorage.removeItem(tabDraft)
    } catch { /* Preserve the previous copy if storage is full. */ }
    return walks().find(w => !w.queued) ?? newWalk()
  }

  function rememberWalk(walk: Walk, queued = false) {
    try {
      const key = prefix + walk.id
      if (localStorage.getItem(key) !== (originals.get(walk) ?? null)) return false
      if (walk.drafts.length) save(walk, queued)
      else localStorage.removeItem(key)
      return true
    } catch { return false }
  }

  function remove(walk: Walk) {
    const key = prefix + walk.id
    if (localStorage.getItem(key) === originals.get(walk)) localStorage.removeItem(key)
  }

  function reopen(walk: Walk) {
    if (localStorage.getItem(prefix + walk.id) === originals.get(walk)) save(walk, false)
  }

  return {readQuestions, rememberQuestions, forgetQuestions, readWalk, rememberWalk, walks, remove, reopen,
    isWalkKey: (key: string | null) => !!key?.startsWith(prefix)}
}
