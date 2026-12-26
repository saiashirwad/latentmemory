<script lang="ts">
  import { onMount, type Snippet } from 'svelte'
  import type { BrowserOAuthClient, OAuthSession } from '@atproto/oauth-client-browser'
  import { SpaceError } from '../../space.ts'
  import bend from '../assets/bend.webp?url'
  import { storageFor } from '../lib/cache.ts'
  import { canWriteReplies, explainSpaceError } from '../lib/session.ts'
  import Account from './Account.svelte'
  import Help from './Help.svelte'
  import SignIn from './SignIn.svelte'
  import Walk from './Walk.svelte'

  interface Props {
    children: Snippet
    variant?: 'think' | 'study' | 'recall'
    preview?: 'signing-in'
  }

  type Screen =
    | { kind: 'welcome' }
    | { kind: 'loading'; activity: string; handle?: string }
    | { kind: 'account'; create: boolean; message: string }
    | { kind: 'walk' }

  let { children, variant = 'think', preview }: Props = $props()
  let screen = $state.raw<Screen>({ kind: 'welcome' })
  let loading = $derived(preview
    ? { activity: 'Signing in', handle: 'you.bsky.social' }
    : screen.kind === 'loading' ? screen : undefined)
  let error = $state('')
  let ready = $state(false)
  let busy = $state(false)
  let account = $state.raw<OAuthSession>()
  let canWrite = $state<boolean>()
  let handle = $state('')
  let identity = $derived(handle ? '@' + handle : account?.did ?? '')

  let client: BrowserOAuthClient
  let scope: string
  let welcome = $state<HTMLElement>()
  let help: ReturnType<typeof Help>
  let walk = $state.raw<ReturnType<typeof Walk>>()

  $effect(() => {
    document.body.classList.toggle('studying', screen.kind === 'walk')
    return () => document.body.classList.remove('studying')
  })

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
    error = message
  }

  function onSessionDeleted(did: string) {
    // The SDK revokes the previous grant while renewing it. Only the active
    // account owns this editor and its cache.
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
        .catch(() => { /* The stable DID is already visible. */ })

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
    if (preview) return
    let disposed = false
    // Only the browser needs OAuth, IndexedDB or access to the callback URL.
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

  async function signIn(name: string) {
    show({ kind: 'loading', activity: 'Signing in', handle: name })
    try {
      await redirect(name, 'handle')
    } catch {
      signedOut('Couldn’t reach your provider. Check your handle and try again.')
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

<div class="landscape" aria-hidden="true">
  <img src={bend} fetchpriority="low" alt="" />
</div>
<header>
  <a class="brand" href={preview ? '/think.html' : '/'} aria-label="Latent Memory home">
    <svg viewBox="2 0 34 36" fill="none" stroke="currentColor" stroke-width="3.7" stroke-linecap="round" aria-hidden="true">
      <path d="M4 15v6 M11 9v18 M18 3v30 M25 10v16 M32 15v6" />
    </svg>LatentMemory
  </a>
  <nav>
    <button class="plain help" id="help" aria-label="How it works" onclick={() => help.show()}>
      <span>How it works</span>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M9.4 9a2.6 2.6 0 1 1 4.1 2.1Q12 12 12 13.4M12 16.7v.1" />
      </svg>
    </button>
    <button id="logout" class="plain" hidden={screen.kind !== 'account' && screen.kind !== 'walk'} disabled={busy} onclick={signOut}>
      Sign out
    </button>
  </nav>
</header>
<main>
  {#if !preview}
    <section id="welcome" bind:this={welcome} hidden={screen.kind !== 'welcome'}>
      {@render children()}
      <SignIn
        {variant}
        disabled={!ready}
        onedit={() => error = ''}
        onopen={() => welcome?.querySelector('audio')?.pause()}
        onsubmit={signIn}
      />
    </section>
  {/if}
  <section id="loading" hidden={!loading} role="status" aria-atomic="true">
    <h1><span id="activity">{loading?.activity ?? ''}</span><span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></h1>
    <p id="signing-account">{loading?.handle ? '@' + loading.handle : ''}</p>
  </section>
  {#if screen.kind === 'account'}
    <Account create={screen.create} message={screen.message} onretry={retry} />
  {/if}
  {#if account && canWrite !== undefined}
    <Walk
      bind:this={walk}
      {account}
      {canWrite}
      visible={screen.kind === 'walk'}
      onready={() => show({ kind: 'walk' })}
      onblocked={blocked}
      {upgrade}
      onbusy={value => busy = value}
      onerror={message => error = message}
    />
  {/if}
  <p role="alert" id="error">{error}</p>
  <noscript>Enable JavaScript to sign in with your account.</noscript>
</main>
<footer>
  <a href="/privacy">Privacy</a>
  <span id="identity">{identity}</span>
</footer>
<Help bind:this={help} {handle} />
