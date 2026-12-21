// The Graph API parameters each publishing option of a queue item becomes.
// What the options are, and which are valid, is the queue contract's
// (contracts/queue/options.ts). Meta's reference:
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
import type { PublishingOptions } from '../../../contracts/queue/options'

export { characters, MAX_ALT_TEXT, MAX_COLLABORATORS, optionsProblem, type PublishingOptions } from '../../../contracts/queue/options'

/** Collaborators and location: the parameters of an image container, a carousel parent and a reel. */
export function sharedParams(options: PublishingOptions | undefined): Record<string, string> {
  const params: Record<string, string> = {}
  if (options?.collaborators) params.collaborators = JSON.stringify(options.collaborators)
  if (options?.location_id) params.location_id = options.location_id
  return params
}

/** The alt text of the image at `index`, as a parameter, when it has one. */
export function altTextParam(options: PublishingOptions | undefined, index: number): Record<string, string> {
  const text = options?.alt_text?.[index]
  return typeof text === 'string' ? { alt_text: text } : {}
}

/** The parameters only a reel has: share to feed (true when absent), the cover image or frame. */
export function reelParams(options: PublishingOptions | undefined): Record<string, string> {
  return {
    share_to_feed: options?.share_to_feed === false ? 'false' : 'true',
    ...sharedParams(options),
    ...(options?.thumb_offset !== undefined && { thumb_offset: String(options.thumb_offset) }),
    ...(options?.cover_url !== undefined && { cover_url: options.cover_url }),
  }
}
