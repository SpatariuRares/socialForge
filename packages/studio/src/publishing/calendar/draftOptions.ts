import type { PublishingOptions } from '../../../shared/publishingOptions'
import { browserKey, type PostRef } from '../../../shared/postIdentity'
import { activeProfile } from '../../shell/profile'

/**
 * The publishing options the owner prepares for a post before it is queued,
 * kept in this browser's localStorage per profile and post (its `browserKey`,
 * the same after a move to another day or a spell in the queue) until the post is
 * scheduled. They are a draft of what Publish sends: nothing is written in
 * the project, and the queue item keeps the options once it exists. Without
 * storage they last as long as the page.
 */
type Post = Pick<PostRef, 'id' | 'cf' | 'kind'>
const key = (post: Post) => `studio:options:${activeProfile.id ?? activeProfile.apiBase}:${browserKey(post)}`

export function loadDraftOptions(post: Post): PublishingOptions | undefined {
  try {
    const raw = localStorage.getItem(key(post))
    const value: unknown = raw ? JSON.parse(raw) : undefined
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as PublishingOptions) : undefined
  } catch {
    return undefined
  }
}

export function saveDraftOptions(post: Post, options: PublishingOptions | undefined): void {
  try {
    if (options) localStorage.setItem(key(post), JSON.stringify(options))
    else localStorage.removeItem(key(post))
  } catch {
    // Without storage the options last as long as the page.
  }
}
