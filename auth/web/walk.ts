import type {OAuthSession} from '@atproto/oauth-client-browser'
import {SpaceError} from '../space.ts'
import {newWalk, storageFor} from './cache.ts'
import {personalLibrary, type Question} from './questions.ts'

const get = (id: string) => document.getElementById(id)!
const button = (id: string) => get(id) as HTMLButtonElement
const reply = get('reply') as HTMLTextAreaElement
const dialog = get('details') as HTMLDialogElement
const list = get('questions')
const status = get('status')
const error = get('error')
const finish = button('finish')
const refresh = button('refresh')
const previous = button('previous')
const next = button('next')

type View = {
  ready: () => void
  browse: () => void
  blocked: (cause: unknown, create: boolean) => void
  upgrade: () => Promise<void>
}

export function openWalk(account: OAuthSession, canWrite: boolean, view: View) {
  const events = new AbortController()
  const {signal} = events
  const library = personalLibrary(account, signal)
  const storage = storageFor(account.did)
  let snapshot = storage.readQuestions()
  let walk = storage.readWalk()
  let current: Question | undefined = walk.drafts[0]?.question
  let queue: Question[] = []
  let sending = false
  let checkAgain = false
  let pending: ReturnType<typeof storage.walks> = []
  let retry = 0
  let delay = 3000
  let lastCheck = 0
  let stored = true
  const draftFor = (q: Question) => walk.drafts.find(d => d.question.id === q.id)
  const changed = (q: Question) => !snapshot?.items.some(item => item.id === q.id && item.cid === q.cid)

  function controls() {
    const index = queue.findIndex(q => q.id === current?.id)
    previous.disabled = next.disabled = sending || queue.length < 2
    button('browse').disabled = sending || !current
    get('progress').textContent = queue.length > 1 ? (index + 1) + ' / ' + queue.length : ''
    finish.disabled = sending || walk.drafts.length === 0
    finish.textContent = sending ? 'Saving…' : canWrite ? 'Finish walk' : 'Allow replies'
    reply.readOnly = sending
    button('logout').disabled = sending
  }

  function draftStatus() {
    const count = walk.drafts.length
    if (!stored) return 'Couldn’t save on this device. Keep this page open and copy your answers.'
    if (count && !canWrite) return 'Approve saving replies once, then finish your walk.'
    if (pending.length) return pending.length === 1 ? 'Walk saved on this device. Waiting to sync.' :
      pending.length + ' walks saved on this device. Waiting to sync.'
    return count ? (count === 1 ? '1 draft' : count + ' drafts') + ' on this device' : ''
  }

  function select(q?: Question) {
    current = q
    get('topic').textContent = q?.topic ?? 'Your questions'
    get('prompt').textContent = q?.text ?? 'No questions yet'
    get('prompt').classList.toggle('long', (q?.text.length ?? 0) > 115)
    get('empty').hidden = !!q
    get('editor').hidden = !q
    const background = get('background') as HTMLDetailsElement
    background.open = false
    background.hidden = !q?.deferred || !(q.quote || q.brief || q.reason)
    for (const field of ['quote', 'brief', 'reason'] as const) {
      get(field).textContent = q?.[field] ?? ''
      get(field).hidden = !q?.[field]
    }
    reply.value = q ? draftFor(q)?.transcript ?? '' : ''
    reply.scrollTop = 0
    status.textContent = draftStatus()
    error.textContent = q && changed(q) ? 'This question changed or closed. Copy your reply before clearing it.' : ''
    controls()
  }

  function navigate(q: Question) {
    dialog.close()
    select(q)
    get('prompt').focus({preventScroll: true})
    get('walk').scrollIntoView({block: 'nearest'})
  }

  function choose() {
    list.replaceChildren()
    let topic = ''
    for (const q of queue) {
      if (q.topic !== topic) {
        const title = document.createElement('h3')
        topic = title.textContent = q.topic
        list.append(title)
      }
      const item = document.createElement('button')
      item.textContent = q.text
      item.setAttribute('aria-current', String(q.id === current?.id))
      if (draftFor(q)) item.dataset.draft = 'true'
      item.onclick = () => navigate(q)
      list.append(item)
    }
  }

  // Never replace the textarea or disturb dictation/selection on a refresh.
  // A changed or removed question with a local reply stays available for copying.
  function render(afterSave?: Set<string>) {
    if (!snapshot) return
    const pinned = walk.drafts.filter(d => changed(d.question)).map(d => d.question)
    const waiting = new Set(pending.flatMap(w => w.drafts.map(d => d.question.id)))
    queue = [...pinned, ...snapshot.items.filter(q => !pinned.some(p => p.id === q.id)
      && (!q.deferred || !waiting.has(q.id) || draftFor(q)))]
    const selected = queue.find(q => afterSave ? !afterSave.has(q.id) : q.id === current?.id) ?? queue[0]
    if (!afterSave && current && selected?.cid === current.cid && selected.id === current.id && !get('walk').hidden) {
      if (changed(current)) error.textContent = 'This question changed or closed. Copy your reply before clearing it.'
      controls()
    } else {
      view.ready()
      select(selected)
    }
    if (dialog.open && !list.hidden) choose()
  }

  function denied(cause: unknown) {
    return cause instanceof SpaceError && (['SpaceNotFound', 'Policy'].includes(cause.code) ||
      [401, 403, 404].includes(cause.status))
  }

  function clearScreen() {
    reply.value = ''
    for (const id of ['prompt', 'topic', 'quote', 'brief', 'reason', 'status', 'progress']) get(id).textContent = ''
    button('resume').hidden = true
    list.replaceChildren()
    dialog.close()
  }

  function block(cause: unknown, create: boolean) {
    snapshot = undefined
    storage.forgetQuestions()
    clearScreen()
    view.blocked(cause, create)
  }

  function readLocal() {
    const saved = storage.walks()
    pending = saved.filter(w => w.queued)
    const drafts = saved.filter(w => !w.queued)
    const nextIndex = drafts.findIndex(w => w.id === walk.id) + 1
    const other = drafts[nextIndex] ?? drafts.find(w => w.id !== walk.id)
    button('resume').hidden = !other
    button('resume').onclick = () => {
      if (!other || !stored) return
      walk = other
      current = other.drafts[0].question
      readLocal()
      render()
      select(current)
    }
  }

  // Finishing only waits for the local write. Send immutable batches in order
  // and keep their IDs until the PDS confirms the exact submitted answers.
  async function sync(create = false) {
    if (signal.aborted || sending) return
    if (refresh.disabled) { checkAgain = true; return }
    clearTimeout(retry)
    lastCheck = Date.now()
    refresh.disabled = true
    readLocal()
    let sent = 0
    let issue = ''
    try {
      let fresh
      if (canWrite && !create) {
        for (const batch of pending) {
          try {
            fresh = await library.finish(batch)
            if (signal.aborted) return
            storage.remove(batch)
            sent += batch.drafts.length
          } catch (cause) {
            if (signal.aborted) return
            if (!(cause instanceof SpaceError && ['Changed', 'Conflict', 'Size'].includes(cause.code))) throw cause
            // A rejected batch becomes editable again. It never replaces a
            // second walk the user started while the first one was syncing.
            storage.reopen(batch)
            if (!walk.drafts.length) {
              walk = storage.readWalk()
              current = walk.drafts[0]?.question
              issue = cause.message
            }
            fresh = undefined
          }
        }
      }
      fresh ??= await library.questions(snapshot, create)
      if (signal.aborted) return
      readLocal()
      storage.rememberQuestions(fresh)
      snapshot = fresh
      render()
      if (issue) {
        select(walk.drafts.find(d => changed(d.question))?.question ?? current)
        if (!error.textContent) error.textContent = issue
      }
      status.textContent = sent && !walk.drafts.length && !pending.length
        ? (sent === 1 ? 'Answer saved to your Space.' : sent + ' answers saved to your Space.') : draftStatus()
      delay = 3000
    } catch (cause) {
      if (signal.aborted) return
      readLocal()
      if (denied(cause)) return block(cause, create)
      if (!snapshot) block(cause, create)
      else status.textContent = pending.length ? draftStatus() : 'Showing saved questions. Refresh to try again.'
      if (pending.length && canWrite) {
        retry = window.setTimeout(() => {
          if (!document.hidden && navigator.onLine) void sync()
        }, delay)
        delay = Math.min(60_000, delay * 2)
      }
    } finally {
      if (!signal.aborted) {
        refresh.disabled = false
        if (checkAgain) { checkAgain = false; void sync() }
      }
    }
  }

  async function submit() {
    if (sending || !walk.drafts.length) return
    error.textContent = ''
    if (!canWrite) {
      if (!stored) { error.textContent = 'Copy your answers before signing in again.'; return }
      sending = true
      controls()
      try { await view.upgrade() }
      catch { error.textContent = 'Couldn’t open sign-in. Your draft is on this device.' }
      finally { sending = false; if (!signal.aborted) controls() }
      return
    }
    stored = storage.rememberWalk(walk, true)
    if (!stored) { status.textContent = draftStatus(); return }
    const answered = new Set(walk.drafts.map(d => d.question.id))
    walk = newWalk()
    readLocal()
    render(answered)
    if (navigator.onLine) void sync()
  }

  reply.oninput = () => {
    if (signal.aborted || sending || !current) return
    const existing = draftFor(current)
    const transcript = reply.value
    if (!transcript.trim()) {
      walk.drafts = walk.drafts.filter(d => d !== existing)
    } else if (existing) existing.transcript = transcript
    else walk.drafts.push({question: current, transcript, createdAt: new Date().toISOString(), id: crypto.randomUUID()})
    stored = storage.rememberWalk(walk)
    if (stored && !walk.drafts.length) walk = newWalk()
    error.textContent = ''
    status.textContent = draftStatus()
    if (changed(current) && !transcript.trim()) render()
    else controls()
  }
  button('browse').onclick = () => { choose(); view.browse() }
  const move = (by: number) => () => {
    const i = queue.findIndex(q => q.id === current?.id)
    navigate(queue[(i + by + queue.length) % queue.length])
  }
  previous.onclick = move(-1)
  next.onclick = move(1)
  finish.onclick = () => void submit()
  refresh.onclick = () => void sync()

  function check() {
    if (document.visibilityState === 'visible' && navigator.onLine && (pending.length || Date.now() - lastCheck >= 15_000)) void sync()
  }
  const timer = window.setInterval(check, 90_000)
  document.addEventListener('visibilitychange', check, {signal})
  window.addEventListener('focus', check, {signal})
  window.addEventListener('online', () => { if (!document.hidden) void sync() }, {signal})
  window.addEventListener('storage', event => {
    if (!storage.isWalkKey(event.key)) return
    readLocal()
    if (event.key?.endsWith('/' + walk.id)) {
      stored = false
      status.textContent = 'This walk changed in another tab. Copy your answer before reloading.'
    }
    if (!event.newValue && !document.hidden) void sync()
  }, {signal})
  readLocal()
  render()
  return {
    sync,
    canLeave() {
      if (sending) return false
      const local = storage.walks()
      if (local.some(w => w.queued) && !confirm('Keep unsynced walks on this device and sign out?')) return false
      const drafts = local.filter(w => !w.queued)
      if ((drafts.length || walk.drafts.length) && !confirm('Sign out and discard unfinished drafts on this device?')) return false
      for (const draft of drafts) storage.remove(draft)
      return true
    },
    stop() {
      events.abort()
      clearInterval(timer)
      clearTimeout(retry)
      button('resume').onclick = null
      refresh.disabled = button('logout').disabled = false
      clearScreen()
      reply.oninput = previous.onclick = next.onclick = finish.onclick = refresh.onclick = button('browse').onclick = null
      storage.forgetQuestions()
    },
  }
}
