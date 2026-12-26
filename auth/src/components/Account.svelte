<script lang="ts">
  import { onMount } from 'svelte'
  import Arrow from './Arrow.svelte'

  interface Props {
    create: boolean
    message: string
    onretry: (create: boolean) => void
  }

  let { create, message, onretry }: Props = $props()
  let heading: HTMLHeadingElement

  onMount(() => heading.focus({ preventScroll: true }))
</script>

<section id="account">
  <h1 class="smaller" id="heading" tabindex="-1" bind:this={heading}>
    {create ? 'Set up your Space' : 'Couldn’t connect'}
  </h1>
  <p class="intro" id="message">{message}</p>
  <div class="actions">
    <button id="action" onclick={() => onretry(create)}>
      <span id="action-label">{create ? 'Create my Space' : 'Try again'}</span>
      <Arrow />
    </button>
  </div>
</section>
