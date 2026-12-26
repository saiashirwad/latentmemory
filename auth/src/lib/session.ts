import { library, SpaceError } from '../../space.ts'

export function canWriteReplies(scope: string) {
  return scope.split(' ').some(grant => {
    const [name, params] = grant.split('?')
    return name === 'space:' + library.spaceType &&
      new URLSearchParams(params).getAll('action').includes('create')
  })
}

export function explainSpaceError(cause: unknown) {
  if (cause instanceof SpaceError) {
    if (cause.code === 'Policy') return 'This Space isn’t personal. For your privacy, it won’t be opened.'
    if (cause.status === 401 || cause.status === 403) {
      return 'Access was denied. Sign out, then sign in again and allow access to your Space.'
    }
    if (cause.status === 404 || cause.status === 501 || cause.code === 'MethodNotImplemented') {
      return 'Your host may not support AT Protocol Spaces yet. Try another account or check with your provider.'
    }
  }
  return 'We couldn’t reach your Space. Check your connection and try again.'
}
