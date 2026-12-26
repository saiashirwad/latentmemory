<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import type { OAuthSession } from '@atproto/oauth-client-browser'
  import type { Question } from '../lib/questions.ts'
  import { WalkEditor } from '../lib/walk.svelte.ts'
  import Arrow from './Arrow.svelte'

  interface Props {
    account: OAuthSession
    canWrite: boolean
    visible: boolean
    onready: () => void
    onblocked: (cause: unknown, create: boolean) => void
    upgrade: () => Promise<void>
    onbusy: (busy: boolean) => void
    onerror: (message: string) => void
  }

  let { account, canWrite, visible, onready, onblocked, upgrade, onbusy, onerror }: Props = $props()

  let section: HTMLElement
  let heading: HTMLHeadingElement
  let reply: HTMLTextAreaElement
  let chooser: HTMLDialogElement
  let choosing = $state(false)
  let sending = $state(false)

  // Session mounts us once per authorized account. Never reinitialize on refresh.
  const editor = untrack(() => new WalkEditor(account, canWrite, {
    onready, onerror,
    onblocked(cause, create) {
      chooser.close()
      onblocked(cause, create)
    },
  }))
  const current = $derived(editor.current)
  const length = $derived(editor.questions.length)
  const hasContext = $derived(current?.deferred && (current.quote || current.brief || current.reason))

  onMount(() => {
    editor.start()
    const timer = window.setInterval(check, 90_000)
    return () => {
      clearInterval(timer)
      editor.disconnect()
    }
  })

  export function sync(create = false) {
    if (!sending) return editor.sync(create)
  }

  export function canLeave() {
    return !sending && editor.canLeave()
  }

  export function stop() {
    chooser.close()
    editor.stop()
  }

  function check() {
    if (!sending) editor.check()
  }

  function choose() {
    choosing = true
    chooser.showModal()
    chooser.scrollTop = 0
  }

  async function navigate(question: Question) {
    chooser.close()
    editor.select(question)
    await tick()
    reply.scrollTop = 0
    heading.focus({ preventScroll: true })
    section.scrollIntoView({ block: 'nearest' })
  }

  function move(by: number) {
    void navigate(editor.questions[(editor.index + by + length) % length])
  }

  async function finish() {
    if (sending || !editor.drafted.size) return
    if (canWrite) return editor.finish()
    if (!editor.canUpgrade()) return
    onerror('')
    sending = true
    onbusy(true)
    try {
      await upgrade()
    } catch {
      onerror('Couldn’t open sign-in. Your draft is on this device.')
    } finally {
      sending = false
      onbusy(false)
    }
  }
</script>

<svelte:document onvisibilitychange={check} />
<svelte:window
  onfocus={check}
  ononline={() => { if (!document.hidden) void sync() }}
  onstorage={(event) => editor.storageChanged(event)}
/>

<section id="walk" bind:this={section} hidden={!visible}>
  <div class="topic-row">
    <button id="browse" aria-label="Choose a question" aria-haspopup="dialog" onclick={choose} disabled={sending || !current}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h13v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm-2 16a2 2 0 0 1 2-2h13M8 3v14" /></svg>
      <span id="topic">{visible ? current?.topic ?? 'Your questions' : ''}</span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
    </button>
    <button id="refresh" class="round" title="Refresh questions" aria-label="Refresh questions"
      disabled={editor.refreshing || sending} onclick={() => sync()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5v6h6M21 19v-6h-6M3.5 10a8.5 8.5 0 0 1 16-2M20.5 14a8.5 8.5 0 0 1-16 2" /></svg>
    </button>
  </div>
  <h1 id="prompt" bind:this={heading} tabindex="-1" class={{ long: (current?.text.length ?? 0) > 115 }}>{visible ? current?.text ?? 'No questions yet' : ''}</h1>
  <p id="empty" class="intro" hidden={!!current}>Ask your agent to leave a question for your next walk.</p>
  {#key current}
    <details id="background" hidden={!hasContext}>
      <summary>Why this question?</summary>
      <blockquote id="quote" hidden={!current?.quote}>{current?.quote}</blockquote>
      <p id="brief" hidden={!current?.brief}>{current?.brief}</p>
      <p id="reason" hidden={!current?.reason}>{current?.reason}</p>
    </details>
  {/key}
  <div id="editor" hidden={!current}>
    <textarea id="reply" aria-label="Your answer" placeholder="Type or dictate your answer…" rows="5"
      autocomplete="off" readonly={sending} bind:this={reply} bind:value={() => editor.answer, value => editor.edit(value)}></textarea>
    <div class="controls">
      <button class="round" id="previous" title="Previous question" aria-label="Previous question"
        disabled={sending || length < 2} onclick={() => move(-1)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12H4m7-7-7 7 7 7" /></svg>
      </button>
      <button class="round" id="next" title="Next question" aria-label="Next question"
        disabled={sending || length < 2} onclick={() => move(1)}>
        <Arrow />
      </button>
      <span id="progress">{length > 1 ? (editor.index + 1) + ' / ' + length : ''}</span>
      <button id="finish" class="primary" disabled={sending || !editor.drafted.size} onclick={finish}>
        {sending ? 'Saving…' : canWrite ? 'Finish walk' : 'Allow replies'}
      </button>
    </div>
  </div>
  <p id="status" role="status">{editor.status}</p>
  <button id="resume" class="plain" hidden={!editor.other} onclick={() => editor.resume()}>Review another draft</button>
</section>

<dialog bind:this={chooser} aria-labelledby="questions-title" onclose={() => choosing = false}>
  <div class="dialog-head">
    <h2 id="questions-title">Your questions</h2>
    <form method="dialog">
      <button aria-label="Close" class="close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12 M18 6 6 18" /></svg>
      </button>
    </form>
  </div>
  <div id="questions" aria-live="polite">
    {#if choosing}
      {#each editor.questions as question, i (question.id)}
        {#if question.topic !== editor.questions[i - 1]?.topic}
          <h3>{question.topic}</h3>
        {/if}
        <button aria-current={question.id === current?.id} data-draft={editor.drafted.has(question.id) || undefined}
          onclick={() => navigate(question)}>{question.text}</button>
      {/each}
    {/if}
  </div>
</dialog>
