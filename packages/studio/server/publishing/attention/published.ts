import type { CalendarPost } from '../../../shared/calendar'

/** The folder of a published dated folder that holds the post, by its `cf` or one of its `alsoIn`. */
export function publishedFolderOf(post: CalendarPost, labels: string[]): string | undefined {
  return [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)].find((cf) =>
    labels.some((label) => cf.startsWith(`${label}/`)),
  )
}

/**
 * Published by some source: a record or a published dated folder (`state`),
 * Instagram (`published`), a content post in the published state (published
 * by hand, with or without publication.json), or a published folder that
 * holds it under another source's date.
 */
export function isPublished(post: CalendarPost, labels: string[]): boolean {
  return (
    post.state === 'published' ||
    post.published !== undefined ||
    post.readiness === 'published' ||
    publishedFolderOf(post, labels) !== undefined
  )
}
