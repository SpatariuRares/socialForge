// The publishing options of a queue item, as schema/manifest.schema.json
// describes them, and why a set of them is not valid. Studio and the
// publisher both read options through `optionsProblem`: an item with invalid
// options is skipped by both. Meta's reference for each option:
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
//
// alt_text: single image and the image children of a carousel, never a video.
// collaborators and location_id: the image container, the carousel parent, the reel.
// thumb_offset, cover_url and share_to_feed: reels only (cover_url wins over thumb_offset).
//
// Plain TypeScript with no imports outside this folder: each package imports
// it by relative source path.
import type { Kind } from './manifest'

export interface PublishingOptions {
  /** One entry per file, in order; null for none (and for a video slide). Posts only. */
  alt_text?: (string | null)[]
  /** Up to 3 Instagram usernames. */
  collaborators?: string[]
  /** The id of a Facebook Page with location data. */
  location_id?: string
  /** The cover frame of a reel, in milliseconds from the start. */
  thumb_offset?: number
  /** A public image for the reel's cover. */
  cover_url?: string
  /** Whether the reel also appears in the feed; true when absent. */
  share_to_feed?: boolean
}

export const MAX_COLLABORATORS = 3
export const MAX_ALT_TEXT = 1000
/** Length in Unicode code points, as the schema's maxLength and Studio count it. */
export const characters = (text: string) => [...text].length

const USERNAME = /^[A-Za-z0-9._]{1,30}$/
const PAGE_ID = /^\d{1,30}$/

const isUrl = (value: unknown) => {
  if (typeof value !== 'string') return false
  try {
    new URL(value)
    return true
  } catch {
    return false
  }
}

/** Why `options` are not valid for an item of this kind with `files` files, or null when they are (or absent). */
export function optionsProblem(options: unknown, kind: Kind, files: number): string | null {
  if (options === undefined) return null
  if (typeof options !== 'object' || options === null || Array.isArray(options)) return 'options is not an object'
  const { alt_text, collaborators, location_id, thumb_offset, cover_url, share_to_feed } = options as Record<string, unknown>
  if (alt_text !== undefined) {
    if (kind !== 'post') return 'options.alt_text is for posts only'
    if (!Array.isArray(alt_text) || alt_text.length !== files) return 'options.alt_text does not have one entry per file'
    if (alt_text.some((text) => text !== null && (typeof text !== 'string' || text === '' || characters(text) > MAX_ALT_TEXT)))
      return `options.alt_text has an entry that is not text of 1 to ${MAX_ALT_TEXT} characters or null`
  }
  if (
    collaborators !== undefined &&
    (!Array.isArray(collaborators) ||
      collaborators.length === 0 ||
      collaborators.length > MAX_COLLABORATORS ||
      collaborators.some((name) => typeof name !== 'string' || !USERNAME.test(name)))
  )
    return `options.collaborators is not a list of 1 to ${MAX_COLLABORATORS} Instagram usernames`
  if (location_id !== undefined && (typeof location_id !== 'string' || !PAGE_ID.test(location_id)))
    return 'options.location_id is not a numeric id'
  for (const [name, value] of [['thumb_offset', thumb_offset], ['cover_url', cover_url], ['share_to_feed', share_to_feed]] as const)
    if (value !== undefined && kind !== 'reel') return `options.${name} is for reels only`
  if (thumb_offset !== undefined && (typeof thumb_offset !== 'number' || !Number.isInteger(thumb_offset) || thumb_offset < 0))
    return 'options.thumb_offset is not a whole number of milliseconds'
  if (cover_url !== undefined && !isUrl(cover_url)) return 'options.cover_url is not a URL'
  if (share_to_feed !== undefined && typeof share_to_feed !== 'boolean') return 'options.share_to_feed is not true or false'
  return null
}
