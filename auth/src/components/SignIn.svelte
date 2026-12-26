<script lang="ts">
  import { tick } from 'svelte'
  import { isValidHandle } from '@atproto/syntax'
  import Arrow from './Arrow.svelte'

  interface Props {
    disabled: boolean
    onedit: () => void
    onsubmit: (handle: string) => Promise<void>
  }

  let { disabled, onedit, onsubmit }: Props = $props()
  let input: HTMLInputElement

  async function submit(event: SubmitEvent) {
    event.preventDefault()
    if (disabled) return

    const handle = input.value.trim().replace(/^@/, '').toLowerCase()
    if (!isValidHandle(handle)) {
      input.setCustomValidity('Enter your complete handle, such as you.bsky.social.')
      input.reportValidity()
      return
    }

    input.value = handle
    await onsubmit(handle)
    // Only a failed redirect returns to this page. Let the form become visible first.
    await tick()
    input.focus()
  }
</script>

<h1>Take a thought<br />for a walk.</h1>
<form id="handle" onsubmit={submit}>
  <span aria-hidden="true">@</span>
  <input
    bind:this={input}
    id="account-handle"
    aria-label="AT Protocol handle"
    required
    maxlength="254"
    spellcheck="false"
    autocapitalize="off"
    autocomplete="username"
    placeholder="you.bsky.social"
    oninput={() => {
      input.setCustomValidity('')
      onedit()
    }}
  />
  <button id="sign-in" type="submit" {disabled}>Sign in <Arrow /></button>
</form>
