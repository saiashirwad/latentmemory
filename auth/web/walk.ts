import type {OAuthSession} from '@atproto/oauth-client-browser'
import {SpaceError} from '../space.ts'
import {storageFor} from './cache.ts'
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
  let generation = 0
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
    if (count && !stored) return 'Browser storage unavailable. Keep this page open.'
    if (count && !canWrite) return 'Approve saving replies once, then finish your walk.'
    return count ? (count === 1 ? '1 draft' : count + ' drafts') + ' in this tab' : ''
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
    queue = [...pinned, ...snapshot.items.filter(q => !pinned.some(p => p.id === q.id))]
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
    delete status.dataset.stale
    list.replaceChildren()
    dialog.close()
  }

  function block(cause: unknown, create: boolean) {
    snapshot = undefined
    storage.forgetQuestions()
    clearScreen()
    view.blocked(cause, create)
  }

  async function sync(create = false) {
    if (signal.aborted || sending || refresh.disabled) return
    const id = ++generation
    lastCheck = Date.now()
    refresh.disabled = true
    try {
      const fresh = await library.questions(snapshot, create)
      if (signal.aborted || id !== generation) return
      storage.rememberQuestions(fresh)
      snapshot = fresh
      render()
      if (status.dataset.stale) {
        delete status.dataset.stale
        status.textContent = draftStatus()
      }
    } catch (cause) {
      if (signal.aborted || id !== generation) return
      if (!snapshot || denied(cause)) block(cause, create)
      else {
        status.dataset.stale = 'true'
        status.textContent = 'Showing saved questions. Refresh to try again.'
      }
    } finally {
      if (!signal.aborted && id === generation) refresh.disabled = false
    }
  }

  async function submit() {
    if (sending || !walk.drafts.length) return
    sending = true
    ++generation
    refresh.disabled = true
    controls()
    error.textContent = ''
    try {
      if (!canWrite) {
        if (!stored) throw new SpaceError('Storage', 'Copy your answers before signing in again.')
        await view.upgrade()
        return
      }
      const fresh = await library.finish(walk)
      if (signal.aborted) return
      const answered = new Set(walk.drafts.map(d => d.question.id))
      const count = walk.drafts.length
      storage.rememberWalk()
      walk = {id: crypto.randomUUID(), drafts: []}
      snapshot = fresh
      storage.rememberQuestions(fresh)
      render(answered)
      delete status.dataset.stale
      status.textContent = count === 1 ? 'Answer saved to your Space.' : count + ' answers saved to your Space.'
    } catch (cause) {
      if (signal.aborted) return
      if (denied(cause)) return block(cause, false)
      error.textContent = cause instanceof SpaceError && ['Changed','Conflict','Size','Storage'].includes(cause.code)
        ? cause.message : 'Couldn’t confirm the walk. Your drafts are here. Try again.'
      if (cause instanceof SpaceError && cause.code === 'Changed') {
        sending = refresh.disabled = false
        await sync()
        if (signal.aborted || !snapshot) return
        const stale = walk.drafts.find(d => changed(d.question))
        if (stale) select(stale.question)
      }
    } finally {
      if (!signal.aborted) {
        sending = refresh.disabled = false
        controls()
      }
    }
  }

  reply.oninput = () => {
    if (signal.aborted || sending || !current) return
    const existing = draftFor(current)
    const transcript = reply.value
    if (!transcript.trim()) {
      walk.drafts = walk.drafts.filter(d => d !== existing)
      if (!walk.drafts.length) walk.id = crypto.randomUUID()
    } else if (existing) existing.transcript = transcript
    else walk.drafts.push({question: current, transcript, createdAt: new Date().toISOString(), id: crypto.randomUUID()})
    stored = storage.rememberWalk(walk)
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
    if (document.visibilityState === 'visible' && navigator.onLine && Date.now() - lastCheck >= 15_000) void sync()
  }
  const timer = window.setInterval(check, 90_000)
  document.addEventListener('visibilitychange', check, {signal})
  window.addEventListener('focus', check, {signal})
  window.addEventListener('online', () => { if (!document.hidden) void sync() }, {signal})
  render()
  return {
    sync,
    canLeave: () => !sending && (!walk.drafts.length || confirm('Sign out and discard the drafts in this tab?')),
    stop() {
      events.abort()
      clearInterval(timer)
      refresh.disabled = button('logout').disabled = false
      clearScreen()
      reply.oninput = previous.onclick = next.onclick = finish.onclick = refresh.onclick = button('browse').onclick = null
      storage.clear()
    },
  }
}
