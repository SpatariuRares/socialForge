import type { CalendarPost, Format } from '../../../shared/calendar'
import { calendarId } from '../../../shared/postIdentity'
import type { CalendarSource } from '../calendar'
import { parsePermalink } from '../permalink'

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
const FIELDS = 'id,timestamp,media_type,media_product_type,permalink,caption,username'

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
  /** The caption as published, absent when it has none. */
  caption?: string
  /** The username of the account that published it. */
  username?: string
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
  /** The caption of each post, by its id, for the posts published elsewhere (see below). */
  captions?: Map<string, string>
}

/**
 * Put the account's media on the calendar next to the known posts.
 *
 * A media matches a known post, strongest first:
 * 0. its id equals the post's `published.media`, set by another source
 *    (the queue's `published.json`);
 * 1. its permalink shortcode equals the one of the post's `permalink`
 *    (`url` of publication.json); the path (`/p/`, `/reel/`, `/reels/`) is ignored;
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
  const byDay = unmatched.filter((c) => {
    const post = posts.find((p) => free(p) && p.permalink !== undefined && p.date === c.date && p.kind === c.kind)
    if (post) claim(post, c.item)
    return !post
  })
  // Published elsewhere: one dated post and one media of its day and format, with the same caption, each the only candidate of the other.
  const captions = options.captions ?? new Map<string, string>()
  const pairs = byDay.flatMap((c) =>
    posts
      .filter((p) => free(p) && p.permalink === undefined && p.state !== 'queued' && !p.offPlan)
      .filter((p) => publishedElsewhere(p, captions.get(p.id), c))
      .map((post) => ({ post, c })),
  )
  const once = <T>(value: T, list: T[]) => list.filter((entry) => entry === value).length === 1
  for (const { post, c } of pairs) {
    if (!once(post, pairs.map((pair) => pair.post)) || !once(c, pairs.map((pair) => pair.c))) continue
    claim(post, c.item)
    post.state = 'published'
    post.publishedElsewhere = true
  }
  const offPlan: CalendarPost[] = []
  for (const c of byDay) {
    if (pairs.some((pair) => pair.c === c && pair.post.publishedElsewhere)) continue
    const cf = `instagram/${c.item.id}`
    offPlan.push({
      id: calendarId(cf, c.kind),
      cf,
      name: firstCaptionLine(c.item.caption) ?? c.code ?? c.item.id,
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

/** A media as the matching rules see it: its format and its day in the profile's time zone. */
export interface DatedMedia {
  item: InstagramMedia
  kind: Format
  date: string
}

/**
 * The rule of a post published elsewhere: a media of the post's day and
 * format whose caption opens with the first line of the post's caption,
 * whole words. Shared by the calendar and the resolution of recorded posts.
 */
export function publishedElsewhere(post: Pick<CalendarPost, 'date' | 'kind'>, caption: string | undefined, media: DatedMedia): boolean {
  return post.date === media.date && post.kind === media.kind && sameCaption(caption, media.item.caption)
}

/** The account's media with their format and day; stories, ads and unknown kinds left out. */
export function datedMedia(media: InstagramMedia[], timeZone?: string): DatedMedia[] {
  const day = dayIn(timeZone)
  return media.flatMap((item) => {
    const kind = formatOf(item)
    return kind ? [{ item, kind, date: day(item.timestamp) }] : []
  })
}

export function firstCaptionLine(caption: string | undefined): string | undefined {
  return caption?.split(/\r?\n/).map((part) => part.trim()).find((part) => part !== '')
}

/** The first line of a caption, in lowercase words only: punctuation, emoji and spacing do not count. */
function captionLine(caption: string | undefined): string {
  const line = firstCaptionLine(caption) ?? ''
  return line.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Whether a media's caption opens with the first line of a post's caption, whole words. */
function sameCaption(post: string | undefined, media: string | undefined): boolean {
  const [own, published] = [captionLine(post), captionLine(media)]
  return own !== '' && (published === own || published.startsWith(`${own} `))
}

/** The calendar format of a media; undefined for stories, ads and unknown kinds. */
export function formatOf(media: InstagramMedia): Format | undefined {
  const product = media.media_product_type
  if (product === 'REELS') return 'reel'
  if (product !== undefined && product !== 'FEED') return undefined
  // A feed video is a reel since Meta publishes every video as one.
  return ({ CAROUSEL_ALBUM: 'carousel', IMAGE: 'image', VIDEO: 'reel' } as const)[media.media_type as 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM']
}

function shortcode(permalink: string | undefined): string | undefined {
  return parsePermalink(permalink)?.shortcode
}

/** Meta writes `+0000`; `Date.parse` wants `+00:00`. */
export function toIso(timestamp: string): string {
  return timestamp.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')
}

function dayIn(timeZone: string | undefined): (timestamp: string) => string {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
  return (timestamp) => format.format(new Date(toIso(timestamp)))
}

/** Where the token comes from: undefined when there is none yet, with the problem to show. */
export type TokenSource = () => Promise<{ token: string } | { token?: undefined; problem: { path: string; message: string } }>

/** Why the media could not be read, as a problem of the Instagram source shows it: never the token. */
export interface MediaProblem {
  path: string
  message: string
}

/** The account's media, from the cache unless `fresh`; a problem when they cannot be read. */
export type MediaRead = (fresh?: boolean) => Promise<InstagramMedia[] | MediaProblem>

export interface MediaReadOptions {
  /** The token, or where to read it each time the media are fetched (token.json of the private bucket). */
  token: string | TokenSource
  fetch?: Fetch
  apiBase?: string
  /** How long the media read stay fresh, in milliseconds. Defaults to five minutes. */
  cacheMs?: number
  /** Defaults to the clock. */
  now?: () => number
}

export const MEDIA_CACHE_MS = 5 * 60_000
const SOURCE = 'instagram'

/**
 * The media of one profile's account, kept `cacheMs` once read (a failure is
 * tried again on the next read). Shared by the calendar and the record of a
 * post published by hand, which checks a pasted permalink against them.
 */
export function instagramMedia(options: MediaReadOptions): MediaRead {
  const tokenOf: TokenSource = typeof options.token === 'string' ? async () => ({ token: options.token as string }) : options.token
  const now = options.now ?? Date.now
  const cacheMs = options.cacheMs ?? MEDIA_CACHE_MS
  let cached: { at: number; media: InstagramMedia[] } | undefined

  async function read(): Promise<InstagramMedia[] | MediaProblem> {
    let token: string | undefined
    try {
      const found = await tokenOf()
      if (found.token === undefined) return found.problem
      token = found.token
      return await fetchPublishedMedia({ token, fetch: options.fetch, apiBase: options.apiBase })
    } catch (error) {
      const message = String((error as Error).message ?? error)
      return { path: token === undefined ? 'Instagram token' : 'Instagram API', message: token ? message.split(token).join('[token]') : message }
    }
  }

  return async (fresh = false) => {
    if (!fresh && cached && now() - cached.at < cacheMs) return cached.media
    const result = await read()
    if (Array.isArray(result)) cached = { at: now(), media: result }
    return result
  }
}

export interface WithInstagramOptions extends PlaceOptions {
  /** The account's media (`instagramMedia`). */
  media: MediaRead
  /** The caption of a post, from its files, to find the posts published elsewhere. */
  captionOf?: (post: CalendarPost) => Promise<string | undefined>
}

/**
 * The calendar hook: a calendar source with the account's media added. When
 * the token or the API fails, the calendar is served without them, with a
 * problem of the Instagram source. No problem, warning or answer holds the token.
 */
export function withInstagram(source: CalendarSource, options: WithInstagramOptions | (MediaReadOptions & Omit<WithInstagramOptions, 'media'>)): CalendarSource {
  const media = 'media' in options ? options.media : instagramMedia(options)

  return async () => {
    const calendar = await source()
    const found = await media()
    if (!Array.isArray(found)) {
      console.warn(`Studio: Instagram media skipped: ${found.message}`)
      return { ...calendar, problems: [...(calendar.problems ?? []), { source: SOURCE, ...found }] }
    }
    const captions = new Map<string, string>()
    if (options.captionOf) {
      const eligible = calendar.posts.filter((post) => post.state !== 'queued' && post.permalink === undefined && post.published === undefined)
      for (const post of eligible) {
        const caption = await options.captionOf(post).catch(() => undefined)
        if (caption !== undefined) captions.set(post.id, caption)
      }
    }
    const posts = placeInstagramMedia(calendar.posts, found, { timeZone: options.timeZone, captions })
    posts.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    return { ...calendar, posts }
  }
}

/** One image or video of a published media, as Instagram serves it (a CDN URL that expires). */
export interface PublishedFile {
  kind: 'image' | 'video'
  url: string
}

/** What a published media shows: its format, its files in order and its caption. */
export interface PublishedMediaFiles {
  format?: Format
  files: PublishedFile[]
  caption?: string
}

interface MediaNode {
  media_type?: string
  media_product_type?: string
  media_url?: string
  thumbnail_url?: string
  caption?: string
  children?: { data?: MediaNode[] }
}

const FILE_FIELDS = 'media_type,media_url,thumbnail_url'

const fileOf = (node: MediaNode): PublishedFile | undefined =>
  node.media_url === undefined ? undefined : { kind: node.media_type === 'VIDEO' ? 'video' : 'image', url: node.media_url }

/**
 * The files of one published media: `GET /<id>` with `media_url`, and for a
 * carousel its `children` in order. A video whose `media_url` Instagram
 * withholds (copyrighted audio) is left out.
 * - https://developers.facebook.com/docs/instagram-platform/reference/instagram-media
 * - https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/children
 */
export async function fetchMediaFiles(options: InstagramOptions, id: string): Promise<PublishedMediaFiles> {
  const fetch = options.fetch ?? globalThis.fetch
  const base = options.apiBase ?? INSTAGRAM_API
  const url = (path: string, fields: string) => {
    const target = new URL(`${base}/${path}`)
    target.search = new URLSearchParams({ fields, access_token: options.token }).toString()
    return target.toString()
  }
  const node = (await getPage(fetch, url(id, `${FILE_FIELDS},media_product_type,caption`))) as unknown as MediaNode
  const format = formatOf({ id, timestamp: '', media_type: node.media_type ?? '', media_product_type: node.media_product_type })
  let nodes: MediaNode[] = [node]
  if (node.media_type === 'CAROUSEL_ALBUM') nodes = ((await getPage(fetch, url(`${id}/children`, FILE_FIELDS))) as unknown as { data?: MediaNode[] }).data ?? []
  const files = nodes.map(fileOf).filter((file): file is PublishedFile => file !== undefined)
  return { ...(format && { format }), files, ...(node.caption !== undefined && { caption: node.caption }) }
}

/** The files of a published media, by its id; a problem, never holding the token, when they cannot be read. */
export type MediaFilesRead = (id: string) => Promise<PublishedMediaFiles | MediaProblem>

export function instagramMediaFiles(options: MediaReadOptions): MediaFilesRead {
  const tokenOf: TokenSource = typeof options.token === 'string' ? async () => ({ token: options.token as string }) : options.token
  return async (id) => {
    let token: string | undefined
    try {
      const found = await tokenOf()
      if (found.token === undefined) return found.problem
      token = found.token
      return await fetchMediaFiles({ token, fetch: options.fetch, apiBase: options.apiBase }, id)
    } catch (error) {
      const message = String((error as Error).message ?? error)
      return { path: token === undefined ? 'Instagram token' : 'Instagram API', message: token ? message.split(token).join('[token]') : message }
    }
  }
}
