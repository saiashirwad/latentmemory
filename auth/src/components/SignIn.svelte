<script lang="ts">
  import { tick } from 'svelte'
  import { isValidHandle } from '@atproto/syntax'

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
      input.setCustomValidity('Enter your complete handle, such as you.example.com.')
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

<form id="handle" onsubmit={submit}>
  <label for="account-handle">Or sign in with your handle</label>
  <div>
    <input
      bind:this={input}
      id="account-handle"
      required
      maxlength="254"
      spellcheck="false"
      autocapitalize="off"
      autocomplete="username"
      placeholder="you.example.com"
      oninput={() => {
        input.setCustomValidity('')
        onedit()
      }}
    />
    <button id="continue" {disabled}>Continue</button>
  </div>
</form>
