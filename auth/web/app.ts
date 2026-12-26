import {BrowserOAuthClient, type BrowserOAuthClientOptions, type OAuthSession} from '@atproto/oauth-client-browser'
import {isValidHandle} from '@atproto/syntax'
import {library, SpaceError} from '../space.ts'
import {storageFor} from './cache.ts'
import {openWalk} from './walk.ts'

const get = (id: string) => document.getElementById(id)!
const dialog = get('details') as HTMLDialogElement
const error = get('error')
const action = get('action')
const list = get('questions')

function show(screen: 'welcome' | 'account' | 'loading' | 'walk', message = '', handle = '') {
  for (const panel of document.querySelectorAll('main > section')) {
    panel.toggleAttribute('hidden', panel.id !== screen)
  }
  document.body.classList.toggle('studying', screen === 'walk')
  get('logout').hidden = screen !== 'account' && screen !== 'walk'
  error.textContent = ''
  get('activity').textContent = message
  get('signing-account').textContent = handle ? '@' + handle : ''
}

function details(guide: boolean) {
  get('details-title').textContent = guide ? 'How it works' : 'Your questions'
  get('guide').hidden = !guide
  list.hidden = guide
  dialog.showModal()
  dialog.scrollTop = 0
}

function welcome(message = '') {
  dialog.close()
  list.replaceChildren()
  get('identity').textContent = ''
  get('setup').textContent = './lm login your.handle\n./lm mcp-config'
  action.onclick = null
  show('welcome')
  error.textContent = message
}

function present(title: string, text: string, label: string, click: () => void) {
  get('heading').textContent = title
  get('message').textContent = text
  get('action-label').textContent = label
  action.onclick = click
  show('account')
  get('heading').focus({preventScroll: true})
}

function explain(cause: unknown) {
  if (cause instanceof SpaceError) {
    if (cause.code === 'Policy') return 'This Space isn’t personal. For your privacy, it won’t be opened.'
    if (cause.status === 401 || cause.status === 403) return 'Access was denied. Sign out, then sign in again and allow access to your Space.'
    if (cause.status === 404 || cause.status === 501 || cause.code === 'MethodNotImplemented') {
      return 'Your host may not support AT Protocol Spaces yet. Try another account or check with your provider.'
    }
  }
  return 'We couldn’t reach your Space. Check your connection and try again.'
}

export async function start(options: BrowserOAuthClientOptions, scope: string) {
  get('help').onclick = () => details(true)
  dialog.onclose = () => list.replaceChildren()
  window.addEventListener('pageshow', event => {
    if (event.persisted) location.reload()
  })
  let session: OAuthSession | undefined
  let walk: ReturnType<typeof openWalk> | undefined
  let client: BrowserOAuthClient
  try {
    client = new BrowserOAuthClient({...options, responseMode: 'fragment',
      onSessionDeleted(did) {
        // During an OAuth callback the SDK revokes the previous grant before
        // installing its replacement. Preserve local replies through renewal.
        if (session?.did !== did) return
        if (walk) walk.stop()
        else storageFor(did).forgetQuestions()
        walk = undefined
        session = undefined
        welcome('Signed out. Sign in again to continue.')
      },
    })
  } catch {
    welcome('Use a browser with site storage enabled to sign in.')
    return
  }

  const input = get('account-handle') as HTMLInputElement
  input.oninput = () => {
    input.setCustomValidity('')
    error.textContent = ''
  }
  get('handle').onsubmit = async event => {
    event.preventDefault()
    const handle = input.value.trim().replace(/^@/, '').toLowerCase()
    if (!isValidHandle(handle)) {
      input.setCustomValidity('Enter your complete handle, such as you.bsky.social.')
      input.reportValidity()
      return
    }
    input.value = handle
    show('loading', 'Signing in', handle)
    try {
      await client.signInRedirect(handle, {
        signal: AbortSignal.timeout(25_000), scope, state: 'handle',
      })
    } catch {
      welcome('Couldn’t reach your provider. Check your handle and try again.')
      input.focus()
    }
  }
  get('logout').onclick = async () => {
    if (!session || (walk && !walk.canLeave())) return
    const {did} = session
    walk?.stop()
    walk = undefined
    session = undefined
    show('loading', 'Signing out')
    try { await client.revoke(did); welcome() }
    catch { welcome('Signed out here. You can also revoke access with your provider.') }
  }

  async function connect(account: OAuthSession) {
    const token = await account.getTokenInfo(false)
    if (session !== account) return
    const canWrite = token.scope.split(' ').some(grant => {
      const [name, params] = grant.split('?')
      return name === 'space:' + library.spaceType && new URLSearchParams(params).getAll('action').includes('create')
    })
    function retry(create = false) {
      show('loading', create ? 'Creating your Space' : 'Checking your Space')
      void walk?.sync(create)
    }
    walk = openWalk(account, canWrite, {
      ready: () => show('walk'),
      browse: () => details(false),
      upgrade: () => client.signInRedirect(account.did, {scope, state: account.did, signal: AbortSignal.timeout(25_000)}),
      blocked(cause, create) {
        if (!create && cause instanceof SpaceError && cause.code === 'SpaceNotFound') {
          present('Set up your Space', 'Keep questions and answers in a personal Space on your account. Your host can read them.',
            'Create my Space', () => retry(true))
        } else present('Couldn’t connect', explain(cause), 'Try again', () => retry())
      },
    })
    if (get('walk').hidden) show('loading', 'Checking your Space')
    void walk.sync()
  }

  const params = client.readCallbackParams()
  if (params) show('loading', 'Finishing sign-in')
  try {
    const result = await client.init(false)
    if (!result) return
    const account = result.session
    if (params && result.state !== 'handle' && result.state !== account.did) {
      await client.revoke(account.did)
      welcome('That account didn’t match. Please sign in again.')
      return
    }
    session = account
    get('identity').textContent = account.did
    void client.identityResolver.resolve(account.did, {signal: AbortSignal.timeout(10_000)}).then(identity => {
      if (session !== account || identity.handle === 'handle.invalid') return
      get('identity').textContent = '@' + identity.handle
      get('setup').textContent = './lm login ' + identity.handle + '\n./lm mcp-config'
    }).catch(() => { /* The stable DID is still available. */ })
    await connect(account)
  } catch {
    if (params) history.replaceState(null, '', '/')
    welcome(params?.get('error') === 'access_denied' ? 'Sign-in canceled.' :
      params ? 'Couldn’t finish sign-in. Start again in this browser.' : 'Couldn’t restore your session. Please sign in again.')
  } finally {
    get('sign-in').removeAttribute('disabled')
  }
}
