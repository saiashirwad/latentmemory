<script lang="ts">
  import { tick } from 'svelte'
  import { isValidHandle } from '@atproto/syntax'
  import Arrow from './Arrow.svelte'

  interface Props {
    variant: 'think' | 'study' | 'recall'
    disabled: boolean
    onedit: () => void
    onsubmit: (handle: string) => Promise<void>
    onopen: () => void
  }

  let { variant, disabled, onedit, onsubmit, onopen }: Props = $props()
  let input: HTMLInputElement
  let dialog = $state<HTMLDialogElement>()

  function chooseAccount() {
    onopen()
    dialog?.showModal()
    input.focus()
  }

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
    dialog?.close()
    await onsubmit(handle)
    // Only a failed redirect returns to this page. Let the form become visible first.
    await tick()
    input.focus()
  }
</script>

{#snippet form(label: string)}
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
    <button id="sign-in" type="submit" {disabled}>{label} <Arrow /></button>
  </form>
{/snippet}

{#if variant === 'think'}
  <h1>Think out loud.</h1>
  {@render form('Sign in')}
{:else}
  {#if variant === 'study'}
    <h1>Study as you <em>walk.</em></h1>
  {:else}
    <h1>What <em>stuck?</em></h1>
  {/if}
  <button id="choose-account" onclick={chooseAccount} aria-haspopup="dialog">
    {variant === 'study' ? 'Sign in with AT Protocol' : 'Sign in with your handle'}
    <Arrow />
  </button>
  <dialog id="signin" bind:this={dialog} aria-labelledby="signin-title">
    <div class="dialog-head">
      <h2 id="signin-title">Sign in with AT Protocol</h2>
      <button type="button" class="close" aria-label="Close" onclick={() => dialog?.close()}>×</button>
    </div>
    <label for="account-handle">Your handle</label>
    {@render form('Continue')}
  </dialog>
{/if}
