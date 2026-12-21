// Publishing image posts, carousels and reels: the PublishDue port of the round.
//
// Image (1 file, never a video): one container with `image_url` and
// `caption`, then `media_publish`. Carousel (2 to 10 files): one child
// container per slide with `is_carousel_item=true`, `image_url` for an image
// and `media_type=VIDEO` with `video_url` for an .mp4 (Meta mixes images and
// videos in one carousel), a bounded wait until every child is FINISHED, then
// the parent container (`media_type=CAROUSEL`, `children`, `caption`). Wait
// for the parent to be FINISHED too before calling `media_publish`.
// The item's publishing options go on the containers Meta
// takes them on (src/options.ts).
// https://developers.facebook.com/docs/instagram-platform/content-publishing/#carousel-posts
//
// Before each item: the duplicate guard (recent profile media, GET /me/media),
// then pacing (src/pacing.ts: quiet hours, then spacing from the last
// publication), then the content publishing limit
// (GET /me/content_publishing_limit). A reel's container is created whatever
// the pacing; only its media_publish waits.
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/
// https://developers.facebook.com/docs/instagram-platform/reference/instagram-media
//
// Reel (1 video): Meta processes the video for minutes, longer than a round.
// The first round creates the container (`media_type=REELS`, `video_url`,
// `caption`, `share_to_feed`, true unless the item says false) and writes it to containers.json at once,
// before anything else. Later rounds read its `status_code`: FINISHED, the
// limit, then `media_publish`; IN_PROGRESS for less than 24 hours, postponed
// with `processing`; ERROR, EXPIRED or 24 hours in progress, failed and the
// container dropped; any other status (PUBLISHED with the reel not on the
// profile), failed with the container kept, so it is never published twice.
// https://developers.facebook.com/docs/instagram-platform/content-publishing/#reels-posts
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media#creating
// https://developers.facebook.com/docs/instagram-platform/reference/instagram-container
//
// Every failure fails the item for this round with its error; the next round
// starts again with new containers (a reel, with the container it kept). A
// kept PUBLISHED container also carries the reason `container-kept`: that item
// fails every round until its owner removes the entry from containers.json.
import type { ContainersRead } from './containers'
import type { GraphClient } from './graph'
import type { QueueItem } from './manifest'
import { altTextParam, reelParams, sharedParams } from './options'
import { inQuietHours, pacingFromVars, tooClose, type Pacing } from './pacing'
import type { FailureReason, Outcome, PostponeReason, RoundOutcome } from './report'
import type { PublishDue, RoundContext } from './round'

/** Status reads per carousel phase (children, then parent), and the pause between them. */
export const CHILD_POLLS = 6
export const CHILD_POLL_INTERVAL_MS = 5_000
/** Pages of recent profile media the duplicate guard reads at most. */
export const PROFILE_PAGES = 10
const PAGE_SIZE = '50'
/** A reel container still IN_PROGRESS this long after its creation fails: Meta expires containers after 24 hours. */
export const CONTAINER_HOURS = 24
const HOUR = 3_600_000

export interface PublishOptions {
  /** A Graph API client for the round's token. */
  client: (token: string) => GraphClient
  /** How the round waits between status reads. */
  sleep?: (ms: number) => Promise<void>
  /** Spacing and quiet hours (src/pacing.ts); their defaults when absent. */
  pacing?: Pacing
}

/** Why the round cannot publish now, from spacing and quiet hours, or null when it can. */
type Gate = () => PostponeReason | null

interface ProfileMedia {
  id: string
  caption: string
  type: string
  at: number
  permalink?: string
}

type Step =
  | { published: Outcome; warning?: string }
  | { already: Outcome }
  | { postponed: PostponeReason }
  | { failed: string; reason?: FailureReason; warning?: string }

/** A video file, by the extension of its URL's path (Studio queues .mp4 videos, .jpg images). */
function isVideo(url: string): boolean {
  let path = url
  try {
    path = new URL(url).pathname
  } catch {
    // Not a URL: its own text.
  }
  return /\.mp4$/i.test(path)
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))
const sameCaption = (a: string, b: string) => a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim()
/** Meta writes timestamps as 2027-01-14T09:20:00+0000. */
const instant = (timestamp: unknown) =>
  typeof timestamp === 'string' ? Date.parse(timestamp.replace(/([+-]\d{2})(\d{2})$/, '$1:$2')) : Number.NaN

const idOf = (body: Record<string, unknown>, what: string): string => {
  if (typeof body.id !== 'string' || body.id === '') throw new Error(`${what}: the answer has no id`)
  return body.id
}

/** `what` failed: its message says which step, the Graph error says why. */
async function step<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw new Error(`${what}: ${message(error)}`)
  }
}

/** Profile media from the newest back to `since` (a UTC instant in ms). */
async function recentMedia(graph: GraphClient, since: number): Promise<ProfileMedia[]> {
  const media: ProfileMedia[] = []
  let target: string | null = '/me/media'
  let params: Record<string, string> = { fields: 'id,caption,media_product_type,timestamp,permalink', limit: PAGE_SIZE }
  for (let page = 0; target !== null && page < PROFILE_PAGES; page++) {
    const body: Record<string, unknown> = await graph.get(target, params)
    const data = Array.isArray(body.data) ? (body.data as Record<string, unknown>[]) : []
    for (const entry of data)
      if (typeof entry.id === 'string')
        media.push({
          id: entry.id,
          caption: typeof entry.caption === 'string' ? entry.caption : '',
          type: String(entry.media_product_type),
          at: instant(entry.timestamp),
          permalink: typeof entry.permalink === 'string' ? entry.permalink : undefined,
        })
    const paging = body.paging as { next?: unknown } | undefined
    const oldest = media.at(-1)?.at ?? Number.NaN
    // Newest first: once a page reaches before `since`, older pages cannot match.
    target = typeof paging?.next === 'string' && !(oldest < since) ? paging.next : null
    params = {}
  }
  return media
}

/**
 * The profile media this item already became, if any. A media id recorded in
 * published.json belongs to its item and never matches another; otherwise the
 * fallback is a media of the same type (FEED for a post, REELS for a reel)
 * with the same caption, within the item's scheduled window: at or after its
 * `at`, and before `until`, the `at` of the next due item with the same type
 * and caption (a media from then on can be that item's), when there is one.
 */
function duplicateOf(item: QueueItem, profile: ProfileMedia[], recorded: ReadonlySet<string>, until: number) {
  const since = Date.parse(item.at)
  const type = mediaType(item)
  return profile.find(
    (media) =>
      !recorded.has(media.id) && media.type === type && media.at >= since && media.at < until && sameCaption(media.caption, item.caption),
  )
}

const mediaType = (item: QueueItem) => (item.kind === 'reel' ? 'REELS' : 'FEED')

/** The end of each due item's window: the `at` of the next due item with the same type and caption, else none. */
function windowEnds(due: QueueItem[]): Map<string, number> {
  const ends = new Map<string, number>()
  for (const item of due) {
    const at = Date.parse(item.at)
    const next = due
      .filter((other) => mediaType(other) === mediaType(item) && sameCaption(other.caption, item.caption))
      .map((other) => Date.parse(other.at))
      .filter((other) => other > at)
    ends.set(item.id, next.length > 0 ? Math.min(...next) : Number.POSITIVE_INFINITY)
  }
  return ends
}

/** Over the content publishing limit: published posts in the last 24 hours at or above the quota. */
async function overLimit(graph: GraphClient): Promise<boolean> {
  const body = await graph.get('/me/content_publishing_limit', { fields: 'quota_usage,config' })
  const usage = (Array.isArray(body.data) ? body.data[0] : undefined) as
    | { quota_usage?: unknown; config?: { quota_total?: unknown } }
    | undefined
  const used = usage?.quota_usage
  const total = usage?.config?.quota_total
  if (typeof used !== 'number' || typeof total !== 'number') throw new Error('the answer has no quota_usage or quota_total')
  return used >= total
}

/** Only FINISHED containers are ready. Return false if the round runs out of polls. */
async function carouselReady(graph: GraphClient, target: { children: string[] } | { parent: string }, sleep: (ms: number) => Promise<void>) {
  const pending = new Set('children' in target ? target.children : [target.parent])
  for (let poll = 0; poll < CHILD_POLLS; poll++) {
    if (poll > 0) await sleep(CHILD_POLL_INTERVAL_MS)
    for (const id of pending) {
      const body = await graph.get(`/${id}`, { fields: 'status_code' })
      const status = body.status_code
      if (status === 'FINISHED') pending.delete(id)
      else if (status !== 'IN_PROGRESS') {
        const label = 'children' in target ? `carousel image ${target.children.indexOf(id) + 1}` : 'carousel container'
        throw new Error(`${label} has status ${String(status)}`)
      }
    }
    if (pending.size === 0) return true
  }
  return false
}

async function publishOne(
  item: QueueItem,
  graph: GraphClient,
  profile: ProfileMedia[],
  round: RoundContext,
  sleep: (ms: number) => Promise<void>,
  until: number,
  gate: Gate,
): Promise<Step> {
  const found = duplicateOf(item, profile, round.recorded, until)
  if (found !== undefined)
    return { already: { id: item.id, media: found.id, ...(found.permalink ? { permalink: found.permalink } : {}) } }
  if (item.kind === 'reel') return publishReel(item, graph, round, gate)
  // Before any container: one created now would only expire while the item waits.
  const wait = gate()
  if (wait !== null) return { postponed: wait }
  if (await step('reading the content publishing limit', () => overLimit(graph))) return { postponed: 'limit' }

  let creation: string
  if (item.files.length === 1 && isVideo(item.files[0]!))
    return { failed: 'a single-file post must be an image (.jpg), not a video: schedule a video as a reel' }
  if (item.files.length === 1) {
    creation = await step('creating the image container', async () =>
      idOf(
        await graph.post('/me/media', {
          image_url: item.files[0]!,
          caption: item.caption,
          ...altTextParam(item.options, 0),
          ...sharedParams(item.options),
        }),
        'image container',
      ),
    )
  } else {
    const children: string[] = []
    for (const [index, url] of item.files.entries()) {
      const slide: Record<string, string> = isVideo(url)
        ? { media_type: 'VIDEO', video_url: url, is_carousel_item: 'true' }
        : { image_url: url, is_carousel_item: 'true', ...altTextParam(item.options, index) }
      children.push(
        await step(`creating the container of carousel ${isVideo(url) ? 'video' : 'image'} ${index + 1}`, async () =>
          idOf(await graph.post('/me/media', slide), isVideo(url) ? 'carousel video' : 'carousel image'),
        ),
      )
    }
    // Not finished within this round: no parent; the next round creates fresh containers.
    if (!(await step('waiting for the carousel images', () => carouselReady(graph, { children }, sleep))))
      return { postponed: 'processing' }
    creation = await step('creating the carousel container', async () =>
      idOf(
        await graph.post('/me/media', {
          media_type: 'CAROUSEL',
          children: children.join(','),
          caption: item.caption,
          ...sharedParams(item.options),
        }),
        'carousel container',
      ),
    )
    // Meta can still be assembling the carousel after every slide is ready.
    if (!(await step('waiting for the carousel container', () => carouselReady(graph, { parent: creation }, sleep))))
      return { postponed: 'processing' }
  }
  return publishContainer(item, graph, creation)
}

/** `media_publish` of a ready container, then its permalink. */
async function publishContainer(item: QueueItem, graph: GraphClient, creation: string): Promise<Step> {
  const media = await step('publishing', async () =>
    idOf(await graph.post('/me/media_publish', { creation_id: creation }), 'media_publish'),
  )

  // Published: from here on nothing fails the item, a missing permalink is a warning.
  try {
    const body = await graph.get(`/${media}`, { fields: 'permalink' })
    if (typeof body.permalink === 'string') return { published: { id: item.id, media, permalink: body.permalink } }
    return { published: { id: item.id, media }, warning: `${item.id}: published as ${media}, with no permalink` }
  } catch (error) {
    return { published: { id: item.id, media }, warning: `${item.id}: published as ${media}, permalink not read: ${message(error)}` }
  }
}

/**
 * One round of a reel: create its container, or read the status of the one
 * containers.json holds and act on it. Never creates a second container while
 * one is recorded, and never publishes a container that is not FINISHED.
 */
async function publishReel(item: QueueItem, graph: GraphClient, round: RoundContext, gate: Gate): Promise<Step> {
  let read: ContainersRead
  try {
    read = await round.containers()
  } catch (error) {
    throw new Error(`reading containers.json: ${message(error)}`)
  }
  if (!read.ok) throw new Error(read.error)

  const pending = read.items[item.id]
  if (pending === undefined) {
    const container = await step('creating the reel container', async () =>
      idOf(
        await graph.post('/me/media', {
          media_type: 'REELS',
          video_url: item.files[0]!,
          caption: item.caption,
          ...reelParams(item.options),
        }),
        'reel container',
      ),
    )
    // At once: a round interrupted after this reads this container again instead of creating another.
    await step('writing containers.json', () => round.keep(item.id, { container, created: round.now.toISOString() }))
    return { postponed: 'processing' }
  }

  const body = await step('reading the reel container status', () =>
    graph.get(`/${pending.container}`, { fields: 'status_code,status' }),
  )
  const status = String(body.status_code)
  const why = typeof body.status === 'string' && body.status !== '' ? `: ${body.status}` : ''
  if (status === 'FINISHED') {
    // Creating and processing the container publishes nothing: only media_publish waits.
    const wait = gate()
    if (wait !== null) return { postponed: wait }
    if (await step('reading the content publishing limit', () => overLimit(graph))) return { postponed: 'limit' }
    return publishContainer(item, graph, pending.container)
  }
  const hours = (round.now.getTime() - Date.parse(pending.created)) / HOUR
  if (status === 'IN_PROGRESS' && hours < CONTAINER_HOURS) return { postponed: 'processing' }
  if (status === 'IN_PROGRESS' || status === 'ERROR' || status === 'EXPIRED') {
    const failed =
      status === 'IN_PROGRESS'
        ? `reel container ${pending.container} still in progress after ${CONTAINER_HOURS} hours, dropped`
        : `reel container ${pending.container} has status ${status}${why}, dropped`
    // Dropped: the next round creates a new container.
    try {
      await round.keep(item.id, undefined)
      return { failed }
    } catch (error) {
      return { failed, warning: `${item.id}: containers.json could not be written, the container is still listed: ${message(error)}` }
    }
  }
  // PUBLISHED with the reel not on the profile, or a status Meta added: a new
  // container could publish the reel twice, so the item waits for its owner.
  return {
    failed: `reel container ${pending.container} has status ${status}${why} and the reel is not on the profile: kept, never published again; check it on Instagram`,
    reason: 'container-kept',
  }
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The PublishDue port for image posts, carousels and reels. */
export function publishPosts({ client, sleep = defaultSleep, pacing = pacingFromVars({}) }: PublishOptions): PublishDue {
  return async (due, round) => {
    const outcome: RoundOutcome & { warnings: string[] } = { published: [], already: [], postponed: [], failed: [], warnings: [] }
    if (due.length === 0) return outcome
    outcome.warnings.push(...pacing.warnings)
    const failAll = (error: string) => {
      for (const item of due) outcome.failed.push({ id: item.id, error })
      return outcome
    }
    if (round.token === null) return failAll('no Instagram token')

    const graph = client(round.token)
    let profile: ProfileMedia[]
    try {
      profile = await recentMedia(graph, Math.min(...due.map((item) => Date.parse(item.at))))
    } catch (error) {
      // Without the duplicate guard nothing is published.
      return failAll(`reading the profile media: ${message(error)}`)
    }

    const ends = windowEnds(due)
    // The last publication: the newest media on the profile, then each item this round publishes.
    let last = Math.max(...profile.map((media) => media.at).filter((at) => !Number.isNaN(at)))
    if (!Number.isFinite(last)) last = Number.NaN
    const gate: Gate = () =>
      inQuietHours(pacing, round.now) ? 'quiet-hours' : tooClose(pacing, round.now, last) ? 'spacing' : null
    for (const item of due) {
      let result: Step
      try {
        result = await publishOne(item, graph, profile, round, sleep, ends.get(item.id)!, gate)
      } catch (error) {
        outcome.failed.push({ id: item.id, error: message(error) })
        continue
      }
      if ('postponed' in result) outcome.postponed.push({ id: item.id, reason: result.postponed })
      if ('failed' in result)
        outcome.failed.push({ id: item.id, error: result.failed, ...(result.reason ? { reason: result.reason } : {}) })
      const done = 'published' in result ? result.published : 'already' in result ? result.already : null
      if (done === null) continue
      if ('published' in result) {
        outcome.published.push(done)
        last = round.now.getTime()
      } else outcome.already.push(done)
      if ('warning' in result && result.warning) outcome.warnings.push(result.warning)
      try {
        await round.record(done)
      } catch (error) {
        // Stop: without the record, the next items could not be told apart from
        // what is on the profile. The next round finds this one there.
        outcome.warnings.push(`${item.id}: published.json could not be written, the round stopped: ${message(error)}`)
        break
      }
      // Recorded: the reel's container is done. Left listed, it is harmless: the item is no longer due.
      const listed = item.kind === 'reel' ? await round.containers().catch(() => null) : null
      if (listed?.ok && listed.items[item.id] !== undefined)
        await round.keep(item.id, undefined).catch((error: unknown) =>
          outcome.warnings.push(`${item.id}: published, but containers.json still lists its container: ${message(error)}`),
        )
    }
    // An unreadable containers.json is left as it is: the report says so once.
    if (due.some((item) => item.kind === 'reel')) {
      const read = await round.containers().catch(() => null)
      if (read !== null && !read.ok) outcome.warnings.push(read.error)
    }
    return outcome
  }
}
