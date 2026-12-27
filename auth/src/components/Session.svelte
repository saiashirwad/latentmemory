<script lang="ts">
  import { onMount, untrack } from 'svelte'
  import type { BrowserOAuthClient, OAuthSession } from '@atproto/oauth-client-browser'
  import { SpaceError } from '../../space.ts'
  import { storageFor } from '../lib/cache.ts'
  import { canWriteReplies, explainSpaceError } from '../lib/session.ts'
  import Account from './Account.svelte'
  import { back, engineering, product, type Use } from '../lib/copy.ts'
  import Help from './Help.svelte'
  import Park from './Park.svelte'
  import SignIn from './SignIn.svelte'
  import Walk from './Walk.svelte'

  let { variant }: { variant?: 'product' } = $props()
  // The page picks its script once; it never changes while open.
  const uses: [Use, Use] = untrack(() => [variant === 'product' ? product : engineering, back])

  type Screen =
    | { kind: 'welcome' }
    | { kind: 'loading'; activity: string; handle?: string }
    | { kind: 'account'; create: boolean; message: string }
    | { kind: 'walk' }

  let screen = $state.raw<Screen>({ kind: 'welcome' })
  let loading = $derived(screen.kind === 'loading' ? screen : undefined)
  let landing = $derived(screen.kind === 'welcome' || screen.kind === 'loading')
  let use = $state.raw<Use>(uses[0])
  // Accounts hosted outside Bluesky need their handle, so offer it once sign-in falls through.
  let offerHandle = $state(false)
  let error = $state('')
  let ready = $state(false)
  let busy = $state(false)
  let account = $state.raw<OAuthSession>()
  let canWrite = $state<boolean>()
  let handle = $state('')
  let identity = $derived(handle ? '@' + handle : account?.did ?? '')

  let client: BrowserOAuthClient
  let scope: string
  let help: ReturnType<typeof Help>
  let walk = $state.raw<ReturnType<typeof Walk>>()

  $effect(() => {
    document.body.classList.toggle('landing', landing)
    document.body.classList.toggle('studying', screen.kind === 'walk')
  })

  function switchTab(event: KeyboardEvent) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    use = event.key === 'ArrowRight' ? uses[0] : uses[1]
    document.getElementById('tab-' + use.id)?.focus()
  }

  function show(next: Screen) {
    screen = next
    error = ''
  }

  function signedOut(message = '') {
    help.close()
    account = undefined
    canWrite = undefined
    handle = ''
    busy = false
    show({ kind: 'welcome' })
    offerHandle = true
    error = message
  }

  function onSessionDeleted(did: string) {
    if (account?.did !== did) return
    if (walk) walk.stop()
    else storageFor(did).forgetQuestions()
    signedOut('Signed out. Sign in again to continue.')
  }

  async function restore() {
    const params = client.readCallbackParams()
    if (params) show({ kind: 'loading', activity: 'Finishing sign-in' })
    try {
      const result = await client.init(false)
      if (!result) return
      const { session, state } = result
      if (params && state !== 'handle' && state !== session.did) {
        await client.revoke(session.did)
        signedOut('That account didn’t match. Please sign in again.')
        return
      }

      account = session
      void client.identityResolver.resolve(session.did, { signal: AbortSignal.timeout(10_000) })
        .then(identity => {
          if (account === session && identity.handle !== 'handle.invalid') handle = identity.handle
        })
        .catch(() => {})

      const token = await session.getTokenInfo(false)
      if (account !== session) return
      show({ kind: 'loading', activity: 'Checking your Space' })
      canWrite = canWriteReplies(token.scope)
    } catch {
      if (params) history.replaceState(null, '', location.pathname)
      signedOut(params?.get('error') === 'access_denied' ? 'Sign-in canceled.' :
        params ? 'Couldn’t finish sign-in. Start again in this browser.' : 'Couldn’t restore your session. Please sign in again.')
    } finally {
      ready = true
    }
  }

  onMount(() => {
    let disposed = false
    async function initialize() {
      try {
        const [sdk, config] = await Promise.all([
          import('@atproto/oauth-client-browser'),
          import('@oauth'),
        ])
        if (disposed) return
        const { options, scope: requestedScope } = config.oauthOptions()
        scope = requestedScope
        client = new sdk.BrowserOAuthClient({ ...options, responseMode: 'fragment', onSessionDeleted })
      } catch {
        signedOut('Use a browser with site storage enabled to sign in.')
        return
      }
      await restore()
    }
    void initialize()
    return () => {
      disposed = true
      void client?.dispose()
    }
  })

  function redirect(identifier: string, state: string) {
    return client.signInRedirect(identifier, { signal: AbortSignal.timeout(25_000), scope, state })
  }

  async function upgrade() {
    if (account) await redirect(account.did, account.did)
  }

  async function signIn(name?: string) {
    show({ kind: 'loading', activity: 'Signing in', handle: name })
    try {
      await redirect(name ?? 'https://bsky.social', 'handle')
    } catch {
      signedOut(name ? 'Couldn’t reach your provider. Check your handle and try again.' : 'Couldn’t reach Bluesky. Please try again.')
    }
  }

  async function signOut() {
    if (!account || (walk && !walk.canLeave())) return
    const { did } = account
    walk?.stop()
    account = undefined
    show({ kind: 'loading', activity: 'Signing out' })
    try {
      await client.revoke(did)
      signedOut()
    } catch {
      signedOut('Signed out here. You can also revoke access with your provider.')
    }
  }

  function blocked(cause: unknown, creating: boolean) {
    const create = !creating && cause instanceof SpaceError && cause.code === 'SpaceNotFound'
    const message = create
      ? 'Keep questions and answers in a personal Space on your account. Your host can read them.'
      : explainSpaceError(cause)
    show({ kind: 'account', create, message })
  }

  function retry(create: boolean) {
    show({ kind: 'loading', activity: create ? 'Creating your Space' : 'Checking your Space' })
    void walk?.sync(create)
  }
</script>

<svelte:window onpageshow={event => { if (event.persisted) location.reload() }} />

<header>
  <a class="brand" href="/">Latent Memory</a>
  {#if landing}
    {#if screen.kind === 'welcome'}
      <div role="tablist" aria-label="Two ways to use it">
        {#each [uses[1], uses[0]] as item (item.id)}
          <button role="tab" id="tab-{item.id}" aria-controls="welcome" aria-selected={use === item} tabindex={use === item ? 0 : -1} onclick={() => use = item} onkeydown={switchTab}>{item.tab}</button>
        {/each}
      </div>
    {/if}
    <button id="sign-in" disabled={!ready || screen.kind === 'loading'} onclick={() => signIn()}>
      <svg viewBox="0 0 568 501" fill="currentColor" aria-hidden="true">
        <path d="M123.121 33.664C188.241 82.553 258.281 181.68 284 234.873c25.719-53.192 95.759-152.32 160.879-201.21C491.866-1.611 568-28.906 568 57.947c0 17.346-9.945 145.713-15.778 166.555-20.275 72.453-94.155 90.933-159.875 79.748C507.222 323.8 536.444 388.56 473.333 453.32c-119.86 122.992-172.272-30.859-185.702-70.281-2.462-7.227-3.614-10.608-3.631-7.733-.017-2.875-1.169.506-3.631 7.733-13.43 39.422-65.842 193.273-185.702 70.281-63.111-64.76-33.89-129.52 80.986-149.071-65.72 11.185-139.6-7.295-159.875-79.748C9.945 203.659 0 75.291 0 57.946 0-28.906 76.135-1.612 123.121 33.664Z" />
      </svg>
      Sign in with Bluesky
    </button>
  {:else}
    <nav>
      <button id="help" onclick={() => help.show()}>How it works</button>
      <button id="logout" disabled={busy} onclick={signOut}>Sign out</button>
    </nav>
  {/if}
</header>
<main>
  <div id="welcome" class={use.id} role="tabpanel" aria-labelledby="tab-{use.id}" hidden={screen.kind !== 'welcome'}>
    <h1>{use.headline}</h1>
    {#if use.line}
      <p class="intro">{use.line}</p>
    {/if}
    {#if offerHandle}
      <SignIn disabled={!ready} onedit={() => error = ''} onsubmit={signIn} />
    {/if}
  </div>
  <section id="loading" hidden={!loading} role="status" aria-atomic="true">
    <h1><span id="activity">{loading?.activity ?? ''}</span>…</h1>
    <p id="signing-account">{loading?.handle ? '@' + loading.handle : ''}</p>
  </section>
  {#if screen.kind === 'account'}
    <Account create={screen.create} message={screen.message} onretry={retry} />
  {/if}
  {#if account && canWrite !== undefined}
    <Walk bind:this={walk} {account} {canWrite} visible={screen.kind === 'walk'} onready={() => show({ kind: 'walk' })} onblocked={blocked} {upgrade} onbusy={value => busy = value} onerror={message => error = message} />
  {/if}
  <p role="alert" id="error">{error}</p>
  <noscript>Enable JavaScript to sign in with your account.</noscript>
</main>
{#if landing}
  <Park {use} />
{:else}
  <footer>
    <a href="/privacy">Privacy</a>
    <span id="identity">{identity}</span>
  </footer>
{/if}
<Help bind:this={help} {handle} />
