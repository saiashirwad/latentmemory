import {ensureValidNsid, ensureValidRecordKey, SpaceRef} from '@atproto/syntax'
import {library, spaceRequest, verifySpace} from '../space.ts'
import type {OAuthSession} from '@atproto/oauth-client-browser'

export function personalLibrary(account: OAuthSession) {
  const {spaceType, skey, collection} = library
  ensureValidNsid(spaceType)
  ensureValidRecordKey(skey)
  const space = new SpaceRef(account.did, spaceType, skey).toString()
  const call = spaceRequest(account)
  const open = (create: boolean) => verifySpace(call, space, library, create)

  // Read the collection only on request. Discard grading context and replies.
  async function questions() {
    await open(false)
    const prompts = new Map<string, {topic: string, text: string, deferred: boolean}>()
    const done = new Set<string>()
    const seen = new Set<string>()
    let cursor: string | undefined
    do {
      const page = await call('listRecords', {repo: account.did, space, collection, limit: '100', ...(cursor && {cursor})})
        .catch(error => {
          if (error.code === 'RepoNotFound' && !cursor) return {records: []}
          throw error
        })
      for (const {value, rkey, collection: name} of page.records) {
        if (name !== collection || value.$type !== collection || rkey !== value.kind + '-' + value.id) {
          throw new Error('Unexpected record')
        }
        if (value.kind === 'cards' || value.kind === 'questions') {
          if (typeof value.prompt === 'string' && typeof value.notebook === 'string') {
            prompts.set(value.id, {topic: value.notebook, text: value.prompt, deferred: value.kind === 'questions'})
          }
        } else if (value.kind === 'walks') {
          for (const attempt of value.attempts) done.add(attempt.cardId)
        } else if (value.kind === 'resolutions') done.add(value.id)
      }
      cursor = page.cursor
      if (cursor) {
        if (typeof cursor !== 'string' || seen.has(cursor)) throw new Error('Repeated page')
        seen.add(cursor)
      }
    } while (cursor)
    return Array.from(prompts, ([id, item]) => ({id, ...item}))
      .filter(item => !item.deferred || !done.has(item.id))
      .sort((a, b) => a.topic.localeCompare(b.topic))
  }
  return {open, questions}
}
