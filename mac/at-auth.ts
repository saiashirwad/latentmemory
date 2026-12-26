import {readFileSync} from 'node:fs'
import {homedir} from 'node:os'
import {join, resolve} from 'node:path'
import {isValidDid} from '@atproto/syntax'
import {clients} from '../auth/clients.ts'
import {InputError} from './records.ts'
import {personalOAuth, privatePath, type Resolver} from './personal-oauth.ts'
import {spaceScope, type Account} from './personal-space.ts'

export type {Account}
export const library = {spaceType: 'app.latentmemory.library', skey: 'personal', collection: 'app.latentmemory.entry'}
export const authHome = resolve(process.env.LM_AT_HOME || join(homedir(), 'Library/Application Support/LatentMemoryAT'))

// This client can add entries and read its own repository. It has no
// permission to replace entries, delete them, or change Space membership.
export function oauth(home = authHome, resolver: Resolver = {}) {
  const scope = spaceScope(library, ['read_self', 'create'], true)
  const registration = resolver.allowHttp ? undefined : clients.mac
  return personalOAuth({scope, home, port: 48137, registration}, resolver)
}

// Only the local test PDS uses password sessions. Never send test credentials
// beyond a literal loopback origin, including through a redirect.
export async function fixtureAccount(path: string): Promise<Account> {
  privatePath(path, false)
  const {service, identifier, password, did} = JSON.parse(readFileSync(path, 'utf8'))
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(service) || identifier !== 'walker.test' || !isValidDid(did)) {
    throw new InputError('Expected a disposable account from tests/at-pds/serve.ts.')
  }
  const reply = await fetch(service + '/xrpc/com.atproto.server.createSession', {
    method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({identifier, password}),
    redirect: 'error', signal: AbortSignal.timeout(10_000),
  })
  if (!reply.ok) throw new InputError('Test account login failed.')
  const session = await reply.json()
  if (session.did !== did || !session.accessJwt) throw new InputError('Unexpected test identity.')
  return {
    did: session.did,
    fetchHandler: (path, init) => {
      const headers = new Headers(init?.headers)
      headers.set('authorization', 'Bearer ' + session.accessJwt)
      return fetch(service + path, {...init, headers, redirect: 'error'})
    },
  }
}
