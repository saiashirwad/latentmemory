<script lang="ts">
  import { onMount } from 'svelte'
  import type { Use } from '../lib/copy.ts'
  import { createPark, type Theme } from '../lib/park.ts'

  let { use }: { use: Use } = $props()

  let root: HTMLElement
  let canvas: HTMLCanvasElement
  let words: HTMLElement
  let orbButton: HTMLElement
  let park = $state.raw<ReturnType<typeof createPark>>()
  let theme = $state<Theme>('day')
  let sound = $state(false)
  let paused = $state(false)
  let calm = $state(false)

  function setTheme(next: Theme) {
    theme = next
    document.documentElement.dataset.theme = next
    park?.setTheme(next)
  }

  onMount(() => {
    calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const dark = matchMedia('(prefers-color-scheme: dark)')
    const system = () => setTheme(dark.matches ? 'night' : 'day')
    // Returning here after sign-out keeps a sky the visitor already picked.
    const chosen = document.documentElement.dataset.theme
    if (chosen === 'day' || chosen === 'night') theme = chosen
    else system()
    const scene = createPark({
      page: root, canvas, words, orbButton,
      text: () => [...document.querySelectorAll('header > *, main > :not([hidden]) > *')],
    })
    scene.start(theme)
    park = scene
    dark.addEventListener('change', system)
    return () => {
      dark.removeEventListener('change', system)
      scene.destroy()
    }
  })

  $effect(() => park?.walk(use.walk))
</script>

<div id="park" class={[use.id, { paused }]} bind:this={root}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  <button id="orb" bind:this={orbButton} aria-label={theme === 'day' ? 'Switch to night' : 'Switch to day'} onclick={() => setTheme(theme === 'day' ? 'night' : 'day')}></button>
  <div id="words" bind:this={words} aria-hidden="true"></div>
  <footer>
    {#if !calm}
      <button aria-pressed={sound} onclick={() => park?.setSound(sound = !sound)}>{sound ? 'Sound on' : 'Sound off'}</button>
      <button onclick={() => park?.setPaused(paused = !paused)}>{paused ? 'Play' : 'Pause'}</button>
    {/if}
    <a href="/privacy">Privacy</a>
  </footer>
</div>
