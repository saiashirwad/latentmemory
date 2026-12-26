import {BrowserOAuthClient, type BrowserOAuthClientOptions, type OAuthSession} from '@atproto/oauth-client-browser'
import {isValidHandle} from '@atproto/syntax'
import {SpaceError} from '../space.ts'
import {personalLibrary} from './questions.ts'

const get = (id: string) => document.getElementById(id)!
const dialog = get('details') as HTMLDialogElement
const handle = get('handle') as HTMLInputElement
const error = get('error')
const action = get('action')
const list = get('questions')

function show(screen: 'welcome' | 'custom' | 'account' | 'loading', message = '') {
  for (const panel of document.querySelectorAll('main > section')) {
    panel.toggleAttribute('hidden', panel.id !== screen)
  }
  error.textContent = ''
  get('activity').textContent = message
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
  action.textContent = label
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
  let client: BrowserOAuthClient
  try {
    client = new BrowserOAuthClient({...options, responseMode: 'fragment',
      onSessionDeleted(did) {
        if (session?.did !== did) return
        session = undefined
        welcome('Signed out. Sign in again to continue.')
      },
    })
  } catch {
    welcome('Use a browser with site storage enabled to sign in.')
    return
  }

  async function begin(identifier?: string) {
    show('loading', identifier ? 'Finding your provider…' : 'Opening Bluesky…')
    const signal = AbortSignal.timeout(25_000)
    try {
      const expected = identifier && await client.identityResolver.resolve(identifier, {signal})
      await client.signInRedirect(expected ? expected.did : 'https://bsky.social', {
        signal, scope, state: expected ? expected.did : 'bluesky',
      })
    } catch {
      if (identifier) {
        show('custom')
        error.textContent = 'Couldn’t connect to that provider. Check the full handle and try again.'
        handle.focus()
      } else welcome('Couldn’t open Bluesky. Check your connection and try again.')
    }
  }

  get('bluesky').onclick = () => void begin()
  get('other').onclick = () => { show('custom'); handle.focus() }
  get('back').onclick = () => { welcome(); get('other').focus() }
  get('handle-form').onsubmit = event => {
    event.preventDefault()
    const identifier = handle.value.trim().replace(/^@/, '').toLowerCase()
    if (!isValidHandle(identifier)) {
      error.textContent = 'Enter a full handle, like alex.bsky.social.'
      handle.focus()
      return
    }
    void begin(identifier)
  }
  get('logout').onclick = async () => {
    if (!session) return
    const {did} = session
    session = undefined
    handle.value = ''
    show('loading', 'Signing out…')
    try { await client.revoke(did); welcome() }
    catch { welcome('Signed out here. You can also revoke access with your provider.') }
  }

  async function browse(account: OAuthSession) {
    list.textContent = 'Loading questions…'
    details(false)
    try {
      const items = await personalLibrary(account).questions()
      if (account !== session || !dialog.open || list.hidden) return
      list.textContent = items.length ? '' : 'No questions yet. Ask your agent to save one for your next walk.'
      let topic = ''
      for (const item of items) {
        if (topic !== item.topic) {
          const heading = document.createElement('h3')
          topic = heading.textContent = item.topic
          list.append(heading)
        }
        const text = document.createElement('p')
        text.textContent = item.text
        list.append(text)
      }
    } catch (cause) {
      if (account === session && dialog.open && !list.hidden) list.textContent = explain(cause)
    }
  }

  async function connect(account: OAuthSession, create = false) {
    show('loading', create ? 'Creating your Space…' : 'Checking your Space…')
    try {
      await personalLibrary(account).open(create)
      if (session !== account) return
      present('Space connected', 'Use this account on your iPhone and with your agent to share questions and finished walks.',
        'View questions', () => void browse(account))
    } catch (cause) {
      if (session !== account) return
      if (!create && cause instanceof SpaceError && cause.code === 'SpaceNotFound') {
        present('Set up your Space', 'Keep questions and answers in a personal Space on your account. Your host can read them.',
          'Create my Space', () => void connect(account, true))
      } else {
        present('Couldn’t connect', explain(cause), 'Try again', () => void connect(account))
      }
    }
  }

  const params = client.readCallbackParams()
  if (params) show('loading', 'Finishing sign-in…')
  try {
    const result = await client.init()
    if (!result) return
    const account = result.session
    if (params && result.state !== 'bluesky' && result.state !== account.did) {
      await client.revoke(account.did)
      welcome('That account didn’t match your handle. Please sign in again.')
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
    get('bluesky').removeAttribute('disabled')
    get('other').removeAttribute('disabled')
  }
}
