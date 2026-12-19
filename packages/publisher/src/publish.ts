// Publishing image posts and carousels: the PublishDue port of the round.
//
// Image (1 file): one container with `image_url` and `caption`, then
// `media_publish`. Carousel (2 to 10 files): one child container per image
// with `is_carousel_item=true`, a bounded wait until every child is FINISHED,
// then the parent container (`media_type=CAROUSEL`, `children`, `caption`),
// then `media_publish`.
// https://developers.facebook.com/docs/instagram-platform/content-publishing/
//
// Before each item: the duplicate guard (recent profile media, GET /me/media)
// and the content publishing limit (GET /me/content_publishing_limit).
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/
// https://developers.facebook.com/docs/instagram-platform/reference/instagram-media
//
// Every failure fails the item for this round with its reason; the next round
// starts again with new containers. Reels are published by a later ticket
// (#28): they are left due and untouched here.
import type { GraphClient } from './graph'
import type { QueueItem } from './manifest'
import type { Outcome, PostponeReason, RoundOutcome } from './report'
import type { PublishDue, RoundContext } from './round'

/** Status reads of the carousel children in one round, and the pause between them. */
export const CHILD_POLLS = 6
export const CHILD_POLL_INTERVAL_MS = 5_000
/** Pages of recent profile media the duplicate guard reads at most. */
export const PROFILE_PAGES = 10
const PAGE_SIZE = '50'

export interface PublishOptions {
  /** A Graph API client for the round's token. */
  client: (token: string) => GraphClient
  /** How the round waits between status reads. */
  sleep?: (ms: number) => Promise<void>
}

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
 * fallback is a feed media with the same caption, published at or after the
 * item's `at`.
 */
function duplicateOf(item: QueueItem, profile: ProfileMedia[], recorded: ReadonlySet<string>) {
  const since = Date.parse(item.at)
  return profile.find(
    (media) => !recorded.has(media.id) && media.type === 'FEED' && media.at >= since && sameCaption(media.caption, item.caption),
  )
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

/** Wait until every child container is FINISHED: true, or still in progress after the bounded wait: false. */
async function childrenFinished(graph: GraphClient, children: string[], sleep: (ms: number) => Promise<void>) {
  const pending = new Set(children)
  for (let poll = 0; poll < CHILD_POLLS; poll++) {
    if (poll > 0) await sleep(CHILD_POLL_INTERVAL_MS)
    for (const child of [...pending]) {
      const body = await graph.get(`/${child}`, { fields: 'status_code' })
      const status = body.status_code
      if (status === 'FINISHED') pending.delete(child)
      else if (status !== 'IN_PROGRESS')
        throw new Error(`carousel image ${children.indexOf(child) + 1} has status ${String(status)}`)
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
): Promise<Step> {
  const found = duplicateOf(item, profile, round.recorded)
  if (found !== undefined)
    return { already: { id: item.id, media: found.id, ...(found.permalink ? { permalink: found.permalink } : {}) } }
  if (await step('reading the content publishing limit', () => overLimit(graph))) return { postponed: 'limit' }

  let creation: string
  if (item.files.length === 1) {
    creation = await step('creating the image container', async () =>
      idOf(await graph.post('/me/media', { image_url: item.files[0]!, caption: item.caption }), 'image container'),
    )
  } else {
    const children: string[] = []
    for (const [index, url] of item.files.entries())
      children.push(
        await step(`creating the container of carousel image ${index + 1}`, async () =>
          idOf(await graph.post('/me/media', { image_url: url, is_carousel_item: 'true' }), 'carousel image'),
        ),
      )
    // Not finished within this round: no parent; the next round creates fresh containers.
    if (!(await step('waiting for the carousel images', () => childrenFinished(graph, children, sleep))))
      return { postponed: 'processing' }
    creation = await step('creating the carousel container', async () =>
      idOf(
        await graph.post('/me/media', { media_type: 'CAROUSEL', children: children.join(','), caption: item.caption }),
        'carousel container',
      ),
    )
  }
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

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** The PublishDue port for image posts and carousels. */
export function publishPosts({ client, sleep = defaultSleep }: PublishOptions): PublishDue {
  return async (due, round) => {
    const outcome: RoundOutcome & { warnings: string[] } = { published: [], already: [], postponed: [], failed: [], warnings: [] }
    // Reels: #28. Left due, not reported.
    const posts = due.filter((item) => item.kind === 'post')
    if (posts.length === 0) return outcome
    const failAll = (error: string) => {
      for (const item of posts) outcome.failed.push({ id: item.id, error })
      return outcome
    }
    if (round.token === null) return failAll('no Instagram token')

    const graph = client(round.token)
    let profile: ProfileMedia[]
    try {
      profile = await recentMedia(graph, Math.min(...posts.map((item) => Date.parse(item.at))))
    } catch (error) {
      // Without the duplicate guard nothing is published.
      return failAll(`reading the profile media: ${message(error)}`)
    }

    for (const item of posts) {
      let result: Step
      try {
        result = await publishOne(item, graph, profile, round, sleep)
      } catch (error) {
        outcome.failed.push({ id: item.id, error: message(error) })
        continue
      }
      if ('postponed' in result) outcome.postponed.push({ id: item.id, reason: result.postponed })
      const done = 'published' in result ? result.published : 'already' in result ? result.already : null
      if (done === null) continue
      if ('published' in result) outcome.published.push(done)
      else outcome.already.push(done)
      if ('warning' in result && result.warning) outcome.warnings.push(result.warning)
      try {
        await round.record(done)
      } catch (error) {
        // Stop: without the record, the next items could not be told apart from
        // what is on the profile. The next round finds this one there.
        outcome.warnings.push(`${item.id}: published.json could not be written, the round stopped: ${message(error)}`)
        break
      }
    }
    return outcome
  }
}
