import type { OAuthSession } from '@atproto/oauth-client-browser'
import { SpaceError } from '../../space.ts'
import { newWalk, storageFor } from './cache.ts'
import { personalLibrary, type Question, type Snapshot, type Walk } from './questions.ts'

type Callbacks = {
  onready: () => void
  onblocked: (cause: unknown, create: boolean) => void
  onerror: (message: string) => void
}

const changedWarning = 'This question changed or closed. Copy your reply before clearing it.'

function denied(cause: unknown) {
  return cause instanceof SpaceError && (['SpaceNotFound', 'Policy'].includes(cause.code) ||
    [401, 403, 404].includes(cause.status))
}

// One instance per signed-in account. Only the editor's view of a walk is reactive.
// The cache tracks the original objects by identity to detect edits in other tabs.
export class WalkEditor {
  current = $state.raw<Question>()
  questions = $state.raw<Question[]>([])
  drafted = $state.raw(new Set<string>())
  index = $derived(this.questions.findIndex(q => q.id === this.current?.id))
  answer = $state('')
  status = $state('')
  refreshing = $state(false)
  other = $state.raw<Walk>()

  readonly #events = new AbortController()
  readonly #storage: ReturnType<typeof storageFor>
  readonly #library: ReturnType<typeof personalLibrary>
  readonly #canWrite: boolean
  readonly #view: Callbacks
  #snapshot?: Snapshot
  #walk: Walk
  #pending: Walk[] = []
  #stored = true
  #checkAgain = false
  #lastCheck = 0
  #delay = 3000
  #retry = 0

  constructor(account: OAuthSession, canWrite: boolean, view: Callbacks) {
    this.#storage = storageFor(account.did)
    this.#library = personalLibrary(account, this.#events.signal)
    this.#canWrite = canWrite
    this.#view = view
    this.#walk = this.#storage.readWalk()
  }

  start() {
    this.#snapshot = this.#storage.readQuestions()
    this.#readLocal()
    this.#reconcile()
    void this.sync()
  }

  #readLocal() {
    const saved = this.#storage.walks()
    this.#pending = saved.filter(w => w.queued)
    const drafts = saved.filter(w => !w.queued)
    const next = drafts.findIndex(w => w.id === this.#walk.id) + 1
    this.other = drafts[next] ?? drafts.find(w => w.id !== this.#walk.id)
  }

  #draftStatus() {
    const count = this.#walk.drafts.length
    if (!this.#stored) return 'Couldn’t save on this device. Keep this page open and copy your answers.'
    if (count && !this.#canWrite) return 'Approve saving replies once, then finish your walk.'
    if (this.#pending.length) return this.#pending.length === 1 ? 'Walk saved on this device. Waiting to sync.' :
      this.#pending.length + ' walks saved on this device. Waiting to sync.'
    return count ? (count === 1 ? '1 draft' : count + ' drafts') + ' on this device' : ''
  }

  #changed(q: Question) {
    return !this.#snapshot?.items.some(item => item.id === q.id && item.cid === q.cid)
  }

  // Changed questions with drafts stay available for copying. Hide completed
  // deferred questions while waiting for the server to acknowledge them.
  #reconcile(answered?: Set<string>) {
    if (!this.#snapshot) return
    this.drafted = new Set(this.#walk.drafts.map(d => d.question.id))
    const pinned = this.#walk.drafts.map(d => d.question).filter(q => this.#changed(q))
    const waiting = new Set(this.#pending.flatMap(w => w.drafts.map(d => d.question.id)))
    this.questions = [...pinned, ...this.#snapshot.items.filter(q => !pinned.some(p => p.id === q.id)
      && (!q.deferred || !waiting.has(q.id) || this.drafted.has(q.id)))]
    const preferred = this.current?.id ?? this.#walk.drafts[0]?.question.id
    const next = this.questions.find(q => answered ? !answered.has(q.id) : q.id === preferred) ?? this.questions[0]

    // Refresh must leave the focused textarea and any dictation session alone.
    if (!answered && this.current && next?.id === this.current.id && next.cid === this.current.cid) {
      if (this.#changed(this.current)) this.#view.onerror(changedWarning)
      return
    }
    this.#view.onready()
    this.select(next)
  }

  select(question?: Question) {
    this.current = question
    this.answer = this.#walk.drafts.find(d => d.question.id === question?.id)?.transcript ?? ''
    this.status = this.#draftStatus()
    this.#view.onerror(question && this.#changed(question) ? changedWarning : '')
  }

  resume() {
    if (!this.other || !this.#stored) return
    this.#walk = this.other
    this.#readLocal()
    this.current = undefined
    this.#reconcile()
  }

  edit(transcript: string) {
    const question = this.current
    if (!question || this.#events.signal.aborted) return
    this.answer = transcript
    const draft = this.#walk.drafts.find(d => d.question.id === question.id)
    const empty = !transcript.trim()
    if (empty) {
      this.#walk.drafts = this.#walk.drafts.filter(d => d !== draft)
    } else if (draft) draft.transcript = transcript
    else this.#walk.drafts.push({ question, transcript, createdAt: new Date().toISOString(), id: crypto.randomUUID() })
    this.#stored = this.#storage.rememberWalk(this.#walk)
    if (this.#stored && !this.#walk.drafts.length) this.#walk = newWalk()
    this.#view.onerror('')
    this.status = this.#draftStatus()
    if (empty && this.#changed(question)) this.#reconcile()
    else if (this.drafted.size !== this.#walk.drafts.length) {
      this.drafted = new Set(this.#walk.drafts.map(d => d.question.id))
    }
  }

  canUpgrade() {
    if (!this.#stored) this.#view.onerror('Copy your answers before signing in again.')
    return this.#stored
  }

  finish() {
    if (!this.#walk.drafts.length || this.#events.signal.aborted) return
    this.#view.onerror('')
    // Persist the entire batch before advancing to a new editable walk.
    this.#stored = this.#storage.rememberWalk(this.#walk, true)
    if (!this.#stored) {
      this.status = this.#draftStatus()
      return
    }
    const answered = this.drafted
    this.#walk = newWalk()
    this.#readLocal()
    this.#reconcile(answered)
    if (navigator.onLine) void this.sync()
  }

  check() {
    if (!document.hidden && navigator.onLine && (this.#pending.length || Date.now() - this.#lastCheck >= 15_000)) {
      void this.sync()
    }
  }

  storageChanged({ key, newValue }: StorageEvent) {
    if (this.#events.signal.aborted || !this.#storage.isWalkKey(key)) return
    this.#readLocal()
    if (key?.endsWith('/' + this.#walk.id)) {
      this.#stored = false
      this.status = 'This walk changed in another tab. Copy your answer before reloading.'
    }
    if (!newValue && !document.hidden) void this.sync()
  }

  async sync(create = false) {
    const { signal } = this.#events
    if (signal.aborted) return
    if (this.refreshing) {
      this.#checkAgain = true
      return
    }
    clearTimeout(this.#retry)
    this.#lastCheck = Date.now()
    this.refreshing = true
    this.#readLocal()
    let sent = 0
    let issue = ''
    try {
      let fresh: Snapshot | undefined
      if (this.#canWrite && !create) {
        for (const batch of this.#pending) {
          try {
            fresh = await this.#library.finish(batch)
            if (signal.aborted) return
            this.#storage.remove(batch)
            sent += batch.drafts.length
          } catch (cause) {
            if (signal.aborted) return
            if (!(cause instanceof SpaceError && ['Changed', 'Conflict', 'Size'].includes(cause.code))) throw cause
            // Keep a newer draft open if this batch was rejected while editing.
            this.#storage.reopen(batch)
            if (!this.#walk.drafts.length) {
              this.#walk = this.#storage.readWalk()
              issue = cause.message
            }
            fresh = undefined
          }
        }
      }
      fresh ??= await this.#library.questions(this.#snapshot, create)
      if (signal.aborted) return
      this.#readLocal()
      this.#storage.rememberQuestions(fresh)
      this.#snapshot = fresh
      this.#reconcile()
      if (issue) {
        const changed = this.#walk.drafts.find(d => this.#changed(d.question))
        this.select((changed ?? this.#walk.drafts[0])?.question ?? this.current)
        if (!changed) this.#view.onerror(issue)
      }
      this.status = sent && !this.#walk.drafts.length && !this.#pending.length
        ? (sent === 1 ? 'Answer saved to your Space.' : sent + ' answers saved to your Space.') : this.#draftStatus()
      this.#delay = 3000
    } catch (cause) {
      if (signal.aborted) return
      this.#readLocal()
      const refused = denied(cause)
      if (refused || !this.#snapshot) {
        this.#clear()
        this.#view.onblocked(cause, create)
        if (refused) return
      } else this.status = this.#pending.length ? this.#draftStatus() : 'Showing saved questions. Refresh to try again.'
      if (this.#pending.length && this.#canWrite) {
        this.#retry = window.setTimeout(() => {
          if (!document.hidden && navigator.onLine) void this.sync()
        }, this.#delay)
        this.#delay = Math.min(60_000, this.#delay * 2)
      }
    } finally {
      this.refreshing = false
      if (this.#checkAgain && !signal.aborted) {
        this.#checkAgain = false
        void this.sync()
      }
    }
  }

  canLeave() {
    const local = this.#storage.walks()
    if (local.some(w => w.queued) && !confirm('Keep unsynced walks on this device and sign out?')) return false
    const drafts = local.filter(w => !w.queued)
    if ((drafts.length || this.#walk.drafts.length) && !confirm('Sign out and discard unfinished drafts on this device?')) return false
    for (const draft of drafts) this.#storage.remove(draft)
    return true
  }

  #clear() {
    this.#snapshot = undefined
    this.#storage.forgetQuestions()
    this.current = undefined
    this.other = undefined
    this.answer = ''
    this.status = ''
    this.questions = []
    this.drafted = new Set()
  }

  disconnect() {
    this.#events.abort()
    clearTimeout(this.#retry)
  }

  stop() {
    this.disconnect()
    this.#clear()
  }
}
