import {isQuestion, type Snapshot, type Walk} from './questions.ts'

// Never use a cached identity to select an account. Call only after the SDK
// has restored the session, then use the DID of that session for both stores.
export function storageFor(did: string) {
  const questions = 'lm:questions:1:' + did
  const replies = 'lm:walk:1:' + did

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

  function readWalk(): Walk {
    try {
      const saved: Walk = JSON.parse(sessionStorage.getItem(replies) ?? 'null')
      const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i
      if (saved && uuid.test(saved.id) && Array.isArray(saved.drafts) && saved.drafts.every(d =>
        isQuestion(d.question) && uuid.test(d.id) && typeof d.transcript === 'string' &&
        typeof d.createdAt === 'string' && Number.isFinite(Date.parse(d.createdAt)))) return saved
    } catch { /* The editor also works in memory. */ }
    return {id: crypto.randomUUID(), drafts: []}
  }

  function rememberWalk(walk?: Walk) {
    try {
      if (walk?.drafts.length) sessionStorage.setItem(replies, JSON.stringify(walk))
      else sessionStorage.removeItem(replies)
      return true
    } catch { return false }
  }

  function clear() {
    forgetQuestions()
    rememberWalk()
  }
  return {readQuestions, rememberQuestions, forgetQuestions, readWalk, rememberWalk, clear}
}
