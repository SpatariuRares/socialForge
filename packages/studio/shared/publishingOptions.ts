/**
 * The publishing options of a queue item (contracts/queue/, `options` of a
 * manifest item), as the publisher sends them to Meta
 * (https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media):
 * alt text per image, collaborators, a location, and for reels the cover
 * frame, a cover image and share to feed. Items queued before them have none.
 */

export interface PublishingOptions {
  /** Posts only: one entry per file, in order; null for none (always for a video slide). */
  alt_text?: (string | null)[]
  /** Up to 3 Instagram usernames, without @. */
  collaborators?: string[]
  /** The id of a Facebook Page with location data. */
  location_id?: string
  /** Reels only: the cover frame, in milliseconds from the start. */
  thumb_offset?: number
  /** Reels only: a public cover image; Meta prefers it to the frame. Studio does not write it yet. */
  cover_url?: string
  /** Reels only: whether the reel also appears in the feed; true when absent. */
  share_to_feed?: boolean
}

export const MAX_COLLABORATORS = 3
export const MAX_ALT_TEXT = 1000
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

/**
 * Why `options` are not valid for a `kind` item of `files` files, or
 * undefined when they are or there are none. The same rules as the
 * publisher's (packages/publisher/src/options.ts) and the contract's schema.
 */
export function optionsProblem(options: unknown, kind: 'reel' | 'post', files: number): string | undefined {
  if (options === undefined) return undefined
  if (typeof options !== 'object' || options === null || Array.isArray(options)) return 'options is not an object'
  const { alt_text, collaborators, location_id, thumb_offset, cover_url, share_to_feed } = options as Record<string, unknown>
  if (alt_text !== undefined) {
    if (kind !== 'post') return 'options.alt_text is for posts only'
    if (!Array.isArray(alt_text) || alt_text.length !== files) return 'options.alt_text does not have one entry per file'
    if (alt_text.some((text) => text !== null && (typeof text !== 'string' || text === '' || [...text].length > MAX_ALT_TEXT))) {
      return `options.alt_text has an entry that is not text of 1 to ${MAX_ALT_TEXT} characters or null`
    }
  }
  if (
    collaborators !== undefined &&
    (!Array.isArray(collaborators) ||
      collaborators.length === 0 ||
      collaborators.length > MAX_COLLABORATORS ||
      collaborators.some((name) => typeof name !== 'string' || !USERNAME.test(name)))
  ) {
    return `options.collaborators is not a list of 1 to ${MAX_COLLABORATORS} Instagram usernames`
  }
  if (location_id !== undefined && (typeof location_id !== 'string' || !PAGE_ID.test(location_id))) return 'options.location_id is not a numeric id'
  for (const [name, value] of [['thumb_offset', thumb_offset], ['cover_url', cover_url], ['share_to_feed', share_to_feed]] as const) {
    if (value !== undefined && kind !== 'reel') return `options.${name} is for reels only`
  }
  if (thumb_offset !== undefined && (typeof thumb_offset !== 'number' || !Number.isInteger(thumb_offset) || thumb_offset < 0)) {
    return 'options.thumb_offset is not a whole number of milliseconds'
  }
  if (cover_url !== undefined && !isUrl(cover_url)) return 'options.cover_url is not a URL'
  if (share_to_feed !== undefined && typeof share_to_feed !== 'boolean') return 'options.share_to_feed is not true or false'
  return undefined
}

/**
 * Options as a person typed them, cleaned up: text trimmed, `@` dropped from
 * usernames, blank entries removed, a blank alt text `null`, and empty
 * options left out. Anything that is not of the expected type is kept as it
 * is, for `optionsProblem` to refuse. `videos` marks the files that are
 * videos: their alt text is always `null`.
 */
export function cleanOptions(input: unknown, videos: boolean[] = []): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return input
  const options: Record<string, unknown> = { ...(input as Record<string, unknown>) }
  if (Array.isArray(options.alt_text)) {
    const texts = options.alt_text.map((text, index) => {
      if (videos[index]) return null
      if (typeof text !== 'string') return text ?? null
      return text.trim() === '' ? null : text.trim()
    })
    options.alt_text = texts.every((text) => text === null) ? undefined : texts
  }
  if (Array.isArray(options.collaborators)) {
    const names = options.collaborators.map((name) => (typeof name === 'string' ? name.trim().replace(/^@/, '') : name)).filter((name) => name !== '')
    options.collaborators = names.length === 0 ? undefined : names
  }
  if (typeof options.location_id === 'string') options.location_id = options.location_id.trim() || undefined
  for (const key of Object.keys(options)) if (options[key] === undefined || options[key] === null) delete options[key]
  return options
}
