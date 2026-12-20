import type { PublishingOptions } from '../../../shared/publishingOptions'
import { activeProfile } from '../../shell/profile'

/**
 * The publishing options the owner prepares for a post before it is queued,
 * kept in this browser's localStorage per profile and post until the post is
 * scheduled. They are a draft of what Publish sends: nothing is written in
 * the project, and the queue item keeps the options once it exists. Without
 * storage they last as long as the page.
 */
const key = (postId: string) => `studio:options:${activeProfile.id ?? activeProfile.apiBase}:${postId}`

export function loadDraftOptions(postId: string): PublishingOptions | undefined {
  try {
    const raw = localStorage.getItem(key(postId))
    const value: unknown = raw ? JSON.parse(raw) : undefined
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as PublishingOptions) : undefined
  } catch {
    return undefined
  }
}

export function saveDraftOptions(postId: string, options: PublishingOptions | undefined): void {
  try {
    if (options) localStorage.setItem(key(postId), JSON.stringify(options))
    else localStorage.removeItem(key(postId))
  } catch {
    // Without storage the options last as long as the page.
  }
}
