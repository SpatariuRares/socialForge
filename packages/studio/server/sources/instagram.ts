import type { CalendarPost, Format } from '../../shared/calendar'
import type { CalendarSource } from '../calendar'

/**
 * The Instagram source: the media already published on the account.
 *
 * It reads the user media endpoint of the Instagram API with Instagram Login,
 * `GET https://graph.instagram.com/v27.0/me/media`, paginated with
 * `paging.next`. Story media are not returned by this endpoint, and the API
 * exposes no endpoint for scheduled media: this source sees published media
 * only.
 * - https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
 * - https://developers.facebook.com/docs/instagram-platform/reference/instagram-media
 *   (fields, `media_type`, `media_product_type`, `timestamp` in UTC)
 */

export const INSTAGRAM_API = 'https://graph.instagram.com/v27.0'
const FIELDS = 'id,timestamp,media_type,media_product_type,permalink'

/** One published media, with the fields Studio asks for. */
export interface InstagramMedia {
  id: string
  /** ISO 8601 in UTC, as Meta writes it: `2026-12-20T09:00:00+0000`. */
  timestamp: string
  /** `IMAGE`, `VIDEO` or `CAROUSEL_ALBUM`. */
  media_type: string
  /** `FEED`, `REELS`, `STORY` or `AD`. */
  media_product_type?: string
  permalink?: string
}

/** The part of `fetch` this source uses; tests pass a simulated API. */
export type Fetch = (url: string) => Promise<Response>

export interface InstagramOptions {
  token: string
  fetch?: Fetch
  /** Defaults to `INSTAGRAM_API`. */
  apiBase?: string
}

/** Every media of the account, most recent first, following each `paging.next`. */
export async function fetchPublishedMedia(options: InstagramOptions): Promise<InstagramMedia[]> {
  const fetch = options.fetch ?? globalThis.fetch
  const first = new URL(`${options.apiBase ?? INSTAGRAM_API}/me/media`)
  first.search = new URLSearchParams({ fields: FIELDS, limit: '100', access_token: options.token }).toString()

  const media: InstagramMedia[] = []
  let next: string | undefined = first.toString()
  while (next) {
    const page = await getPage(fetch, next)
    media.push(...(page.data ?? []))
    next = page.paging?.next
  }
  return media
}

interface MediaPage {
  data?: InstagramMedia[]
  paging?: { next?: string }
  error?: { message?: string }
}

async function getPage(fetch: Fetch, url: string): Promise<MediaPage> {
  const response = await fetch(url)
  let body: MediaPage = {}
  try {
    body = (await response.json()) as MediaPage
  } catch {
    // An unreadable body: the status alone says what went wrong.
  }
  if (!response.ok) {
    // Only Meta's message: the URL holds the token.
    throw new Error(`Instagram API, HTTP ${response.status}: ${body.error?.message ?? 'no message'}`)
  }
  return body
}

export interface PlaceOptions {
  /** The IANA time zone that gives a media its day. Defaults to the system's. */
  timeZone?: string
}

/**
 * Put the account's media on the calendar next to the known posts.
 *
 * A media matches a known post, strongest first:
 * 0. its id equals the post's `published.media`, set by another source
 *    (the queue's `published.json`);
 * 1. its permalink shortcode equals the one of the post's `permalink`
 *    (`url` of publication.json); the path (`/p/`, `/reel/`) is ignored;
 * 2. otherwise, its day and format equal those of a recorded post (one with
 *    a permalink) that no media matched yet, so the second format of a
 *    multi-format post (one publication.json, one permalink) finds its media
 *    too. The earliest media of the day wins. Posts without a permalink
 *    (planned ones) are never matched this way.
 *
 * A matched post gets `published` (media id and permalink). A media that matches nothing is off-plan:
 * it occupies its day with its format, owned by Instagram. Stories, ads and
 * media of an unknown kind are left out. Returns the known posts, then the
 * off-plan ones by date.
 */
export function placeInstagramMedia(
  known: CalendarPost[],
  media: InstagramMedia[],
  options: PlaceOptions = {},
): CalendarPost[] {
  const posts = known.map((post) => ({ ...post }))
  const day = dayIn(options.timeZone)
  const candidates = media
    .map((item) => ({ item, kind: formatOf(item), date: day(item.timestamp), code: shortcode(item.permalink) }))
    .filter((c): c is typeof c & { kind: Format } => c.kind !== undefined)
    .sort((a, b) => Date.parse(toIso(a.item.timestamp)) - Date.parse(toIso(b.item.timestamp)))

  const claimed = new Set<CalendarPost>()
  const claim = (post: CalendarPost, item: InstagramMedia) => {
    claimed.add(post)
    post.published = { ...(post.published ?? {}), media: item.id, ...(item.permalink ? { permalink: item.permalink } : {}) }
  }
  const free = (post: CalendarPost) => !claimed.has(post) && post.published === undefined
  const byId = candidates.filter((c) => {
    const post = posts.find((p) => !claimed.has(p) && p.published?.media === c.item.id)
    if (post) claim(post, c.item)
    return !post
  })
  const unmatched = byId.filter((c) => {
    const post = posts.find((p) => free(p) && c.code !== undefined && shortcode(p.permalink) === c.code)
    if (post) claim(post, c.item)
    return !post
  })
  const offPlan: CalendarPost[] = []
  for (const c of unmatched) {
    const post = posts.find((p) => free(p) && p.permalink !== undefined && p.date === c.date && p.kind === c.kind)
    if (post) {
      claim(post, c.item)
      continue
    }
    const cf = `instagram/${c.item.id}`
    offPlan.push({
      id: `${cf}#${c.kind}`,
      cf,
      name: c.code ?? c.item.id,
      kind: c.kind,
      date: c.date,
      state: 'published',
      offPlan: true,
      dateSource: 'instagram',
      published: { media: c.item.id, ...(c.item.permalink ? { permalink: c.item.permalink } : {}) },
    })
  }
  offPlan.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  return [...posts, ...offPlan]
}

/** The calendar format of a media; undefined for stories, ads and unknown kinds. */
function formatOf(media: InstagramMedia): Format | undefined {
  const product = media.media_product_type
  if (product === 'REELS') return 'reel'
  if (product !== undefined && product !== 'FEED') return undefined
  // A feed video is a reel since Meta publishes every video as one.
  return ({ CAROUSEL_ALBUM: 'carousel', IMAGE: 'image', VIDEO: 'reel' } as const)[media.media_type as 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM']
}

function shortcode(permalink: string | undefined): string | undefined {
  return permalink?.match(/^https:\/\/www\.instagram\.com\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)\/?/)?.[1]
}

/** Meta writes `+0000`; `Date.parse` wants `+00:00`. */
function toIso(timestamp: string): string {
  return timestamp.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
}

function dayIn(timeZone: string | undefined): (timestamp: string) => string {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  return (timestamp) => format.format(new Date(toIso(timestamp)))
}

/**
 * The calendar hook: a calendar source with the account's media added.
 * When the API fails the calendar is served without them, with a warning.
 */
export function withInstagram(source: CalendarSource, options: InstagramOptions & PlaceOptions): CalendarSource {
  return async () => {
    const calendar = await source()
    let media: InstagramMedia[]
    try {
      media = await fetchPublishedMedia(options)
    } catch (error) {
      console.warn(`Studio: Instagram media skipped: ${(error as Error).message}`)
      return calendar
    }
    const posts = placeInstagramMedia(calendar.posts, media, options)
    posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    return { ...calendar, posts }
  }
}
