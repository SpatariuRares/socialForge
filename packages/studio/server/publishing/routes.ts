/**
 * The routes of the Publishing area: the calendar, the previews, planning
 * and scheduling. The writing routes answer only this machine (see
 * `handleWrites`); the reads, like every `/api/*` read, are checked the
 * same way by the server first (`server/app.ts`).
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { localWriteRefusal, readJsonBody, sendFile, sendJson, sendMedia, sendNotFound, type AreaRoutes } from '../http'
import { isFormat } from './checks'
import { follow, postFolder } from '../../shared/postIdentity'
import { hasReminder, remindersFile } from '../../shared/reminders'
import { todayIn } from '../../shared/timeZone'
import type { CalendarData, CalendarPost } from '../../shared/calendar'
import type { PostOffers } from '../../shared/postOffers'
import { writeStoredZip } from '../zip'
import type { MediaReader } from './postMedia'
import { emptyCalendar, type CalendarSource } from './calendar'
import type { BatchRequest, Scheduler } from './scheduling'
import type { Planner, PlanningConfig } from './planning'
import { forPlanning } from './profileCalendar'
import type { PostRecorder } from './recordPost'
import type { AnalyticsConfig } from '../analytics/insights'

export interface PublishingOptions {
  /** Today's ISO date in the profile's time zone, for the offers. Defaults to this machine's date. */
  today?: () => string
  /** Where calendar data comes from. Defaults to an empty calendar. */
  loadCalendar?: CalendarSource
  /**
   * The preview image file of a post or a candidate, by its id, for
   * `GET /api/preview?id=` (see `server/publishing/preview.ts`). Without it
   * every preview is 404.
   */
  findPreview?: (id: string) => Promise<string | undefined>
  /**
   * The whole media of a post, for `GET /api/post-media?cf=&format=` and
   * `GET /api/media?cf=&file=` (see `server/publishing/postMedia.ts`).
   * Without it both are 404.
   */
  media?: MediaReader
  /**
   * Scheduling (see `server/publishing/scheduling/`), served by
   * `/api/schedule*` (`POST /api/schedule/move` and `/api/schedule/batch*` included), `POST /api/unschedule`, `/api/publication/*` and
   * `/api/cleanup*`. Without it those routes are 404.
   */
  scheduler?: Scheduler
  /** Optional, independently enabled local editorial changes. */
  planning?: PlanningConfig
  /**
   * Record a post published outside Studio (`server/publishing/recordPost.ts`),
   * served by `POST /api/publication/post/preview` and `/record`, with or
   * without scheduling. Without it those routes are 404.
   */
  recorder?: PostRecorder
  /** Where the Analytics area reads the posts' `insights.json` (`server/analytics/`). Without it Analytics says the profile has no content folder. */
  analytics?: AnalyticsConfig
}

/** The routes of the post recorder, served by `handleWrites` behind its checks. */
const POST_RECORD_ROUTES = ['/api/publication/post/preview', '/api/publication/post/record']

/** The routes that can write, served by `handleWrites` behind its checks. */
const WRITE_ROUTES = ['/api/schedule', '/api/unschedule', '/api/publication/', '/api/cleanup']

/** Days of free slots `GET /api/schedule/slots` suggests. */
const SLOT_DAYS = 7
/** The largest request body the scheduling routes read. */
const MAX_BODY = 16 * 1024

export function publishingRoutes(options: PublishingOptions): AreaRoutes {
  // Planning is the last step of the profile calendar, over the calendar as served here.
  const { load: loadCalendar, offered, planner } = forPlanning(options.loadCalendar ?? emptyCalendar, options.planning, options.today)
  const findPreview = options.findPreview ?? (async () => undefined)
  const scheduler = options.scheduler
  const recorder = options.recorder

  return async (request, response, url) => {
    if (
      (scheduler && WRITE_ROUTES.some((prefix) => url.pathname.startsWith(prefix))) ||
      (planner && url.pathname === '/api/plan') ||
      (recorder && POST_RECORD_ROUTES.includes(url.pathname))
    ) {
      await handleWrites(request, response, url, offered, scheduler, planner, recorder)
      return true
    }
    if (url.pathname === '/api/calendar' && request.method === 'GET') {
      sendJson(response, 200, await loadCalendar())
      return true
    }
    if (url.pathname === '/api/reminders.ics' && request.method === 'GET') {
      await sendReminders(response, await loadCalendar(), url.searchParams.get('post'), options)
      return true
    }
    if (url.pathname === '/api/preview' && request.method === 'GET') {
      // The request names an id only, never a path.
      const path = await findPreview(url.searchParams.get('id') ?? '')
      if (path === undefined) sendNotFound(response)
      else await sendFile(response, path)
      return true
    }
    if (options.media && request.method === 'GET' && (url.pathname === '/api/post-media' || url.pathname === '/api/media')) {
      // The request names post folders and a file name only, never a path.
      const cfs = url.searchParams.getAll('cf')
      if (url.pathname === '/api/post-media') {
        const format = url.searchParams.get('format')
        if (!isFormat(format)) sendJson(response, 400, { error: 'format must be reel, carousel or image' })
        else sendJson(response, 200, await options.media.read(cfs, format))
        return true
      }
      const path = await options.media.file(cfs, url.searchParams.get('file') ?? '')
      if (path === undefined) sendNotFound(response)
      else await sendMedia(request, response, path)
      return true
    }
    if (options.media && request.method === 'GET' && url.pathname === '/api/export') {
      await sendExport(request, response, options.media, url.searchParams.getAll('cf'), url.searchParams.get('format'))
      return true
    }
    return false
  }
}

/**
 * The reminders of the posts still to come (`shared/reminders.ts`), or of
 * one post, as an iCalendar file. Each caption is read whole, as the preview
 * shows it. 404 when no post has a reminder.
 */
async function sendReminders(
  response: ServerResponse,
  calendar: CalendarData,
  id: string | null,
  options: Pick<PublishingOptions, 'media' | 'today'>,
): Promise<void> {
  const today = options.today?.() ?? todayIn(calendar.timeZone)
  const posts = calendar.posts.filter((post) => (id === null || post.id === id) && hasReminder(post, today))
  if (posts.length === 0) return sendJson(response, 404, { error: 'No Ready or Queued post from today on.' })
  const reminders = await Promise.all(
    posts.map(async (post) => {
      const cfs = [...new Set([post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)].filter((cf) => cf !== ''))]
      const caption = cfs.length > 0 ? (await options.media?.read(cfs, post.kind))?.caption?.text : undefined
      return { post, ...(caption !== undefined && { caption }) }
    }),
  )
  const name = id === null ? 'social-forge-reminders' : postFolder(posts[0].cf).replace(/[^A-Za-z0-9._-]/g, '') || 'reminder'
  response.writeHead(200, {
    'content-type': 'text/calendar; charset=utf-8',
    'content-disposition': `attachment; filename="${name}.ics"`,
    'cache-control': 'no-store',
  })
  response.end(remindersFile(reminders, calendar.timeZone))
}

/**
 * The plan B export of a post, to publish it by hand: a carousel as one
 * stored ZIP of its slides in order, streamed; a reel or an image as its
 * file. Named by the post folder. A post with a slide missing or outside the
 * trusted media roots is refused with 409 and the problem, before any byte.
 */
async function sendExport(
  request: IncomingMessage,
  response: ServerResponse,
   media: MediaReader,
  cfs: string[],
  format: string | null,
): Promise<void> {
  if (!isFormat(format)) return sendJson(response, 400, { error: 'format must be reel, carousel or image' })
  const result = await media.exportFiles(cfs, format)
  if ('problem' in result) return sendJson(response, 409, { error: result.problem })
  const base = postFolder(cfs[0] ?? '').replace(/[^A-Za-z0-9._-]/g, '') || 'post'
  if (format !== 'carousel') {
    const [file] = result.files
    const extension = file.name.slice(file.name.lastIndexOf('.'))
    response.setHeader('content-disposition', `attachment; filename="${base}${extension}"`)
    return sendMedia(request, response, file.path)
  }
  response.writeHead(200, {
    'content-type': 'application/zip',
    'content-disposition': `attachment; filename="${base}.zip"`,
    'cache-control': 'no-store',
  })
  try {
    await writeStoredZip(response, result.files)
    response.end()
  } catch {
    // The headers are gone: cut the download so it cannot be saved as a whole archive.
    response.destroy()
  }
}

/**
 * The scheduling routes. They answer only a request from this machine
 * (a loopback address) that sends JSON, addressed to a loopback host name
 * and from no other web page than Studio's own: a page elsewhere, even one
 * whose name was rebound to 127.0.0.1, cannot make the browser schedule a post.
 */
async function handleWrites(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  offered: CalendarSource,
  scheduler?: Scheduler,
  planner?: Planner,
  recorder?: PostRecorder,
): Promise<void> {
  const refused = localWriteRefusal(request, 'Scheduling')
  if (refused) return sendJson(response, 403, { error: refused })

  if (scheduler && url.pathname === '/api/schedule/slots' && request.method === 'GET') {
    const post = url.searchParams.get('post') ?? ''
    const from = url.searchParams.get('from') ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return sendJson(response, 400, { error: 'from must be YYYY-MM-DD' })
    return sendJson(response, 200, { slots: await scheduler.slots(post, from, SLOT_DAYS) })
  }
  if (request.method !== 'POST') return sendJson(response, 404, { error: 'Not found' })
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) {
    return sendJson(response, 415, { error: 'Send application/json' })
  }
  const body = await readJsonBody(request, MAX_BODY)
  if (body === undefined) return sendJson(response, 400, { error: 'The body is not a JSON object' })
  const dispatch = async () => {
    // The post must offer the action: refused with the reason its offers give, before the scheduler or the recorder checks it.
    const reason = await offerRefusal(url.pathname, body, offered)
    if (reason) return sendJson(response, 422, { status: 'refused', problems: [reason], warnings: [] })
    return applyWrite(response, url, body, scheduler, planner, recorder)
  }
  return planner ? planner.run(dispatch) : dispatch()
}

async function applyWrite(
  response: ServerResponse,
  url: URL,
  body: Record<string, unknown>,
  scheduler?: Scheduler,
  planner?: Planner,
  recorder?: PostRecorder,
): Promise<void> {
  if (planner && url.pathname === '/api/plan') {
    const { status, body: result } = await planner.save(body)
    return sendJson(response, status, result)
  }
  if (recorder && POST_RECORD_ROUTES.includes(url.pathname)) {
    const request = { post: typeof body.post === 'string' ? body.post : '', ...(typeof body.permalink === 'string' && { permalink: body.permalink }), ...(typeof body.at === 'string' && { at: body.at }) }
    const outcome = url.pathname.endsWith('/preview') ? await recorder.preview(request) : await recorder.record(request)
    return sendJson(response, outcome.status === 'refused' ? 422 : 200, outcome)
  }
  if (!scheduler) return sendJson(response, 404, { error: 'Not found' })
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '')
  // The slot: `at` as the queue writes it, or a day and a time the scheduler writes with the profile's offset.
  const slot = () => (typeof body.at === 'string' ? body.at : (scheduler.slotAt(text('day'), text('time')) ?? ''))

  if (url.pathname === '/api/schedule/check') return sendJson(response, 200, await scheduler.check(text('post'), slot()))
  if (url.pathname === '/api/schedule') {
    const outcome = await scheduler.schedule(text('post'), slot(), body.options)
    return sendJson(response, outcome.status === 'scheduled' ? 200 : 422, outcome)
  }
  if (url.pathname === '/api/schedule/batch/preview') {
    const posts = body.posts
    if (!Array.isArray(posts) || !posts.every((post) => typeof post === 'string')) {
      return sendJson(response, 400, { error: 'posts must be a list of post ids' })
    }
    return sendJson(response, 200, await scheduler.previewBatch(posts))
  }
  if (url.pathname === '/api/schedule/batch') {
    const posts = batchRequests(body.posts)
    const revision = body.revision
    if (!posts) return sendJson(response, 400, { error: 'posts must be a list of { post, at, options? }' })
    if (typeof revision !== 'string' && revision !== null) return sendJson(response, 400, { error: 'revision must be the one the preview answered' })
    const outcome = await scheduler.scheduleBatch(posts, revision)
    return sendJson(response, outcome.status === 'scheduled' ? 200 : 422, outcome)
  }
  if (url.pathname === '/api/schedule/move') {
    // A day alone keeps the item's time.
    const outcome = body.at === undefined && body.time === undefined
      ? await scheduler.moveToDay(text('item'), text('day'))
      : await scheduler.move(text('item'), slot())
    return sendJson(response, outcome.status === 'moved' ? 200 : 422, outcome)
  }
  if (url.pathname === '/api/unschedule') {
    const outcome = await scheduler.unschedule(text('item'))
    return sendJson(response, outcome.status === 'unscheduled' ? 200 : 422, outcome)
  }
  if (url.pathname === '/api/publication/preview') {
    const outcome = await scheduler.previewRecord(text('item'))
    return sendJson(response, outcome.status === 'refused' ? 422 : 200, outcome)
  }
  if (url.pathname === '/api/publication/record') {
    const outcome = await scheduler.record(text('item'))
    return sendJson(response, outcome.status === 'refused' ? 422 : 200, outcome)
  }
  if (url.pathname === '/api/cleanup/preview') return sendJson(response, 200, await scheduler.previewCleanup())
  if (url.pathname === '/api/cleanup') {
    const items = body.items
    if (!Array.isArray(items) || !items.every((item) => typeof item === 'string')) {
      return sendJson(response, 400, { error: 'items must be a list of item ids' })
    }
    const outcome = await scheduler.cleanup(items)
    return sendJson(response, outcome.status === 'cleaned' ? 200 : 422, outcome)
  }
  return sendJson(response, 404, { error: 'Not found' })
}

type PostOfCalendar = (posts: CalendarPost[]) => CalendarPost | undefined

/** The action each scheduling and recording write takes, and how it finds its post on the calendar. */
function actionOf(pathname: string, body: Record<string, unknown>): { action: keyof PostOffers; find: PostOfCalendar } | undefined {
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '')
  const byPost: PostOfCalendar = (posts) => follow(text('post'), posts)
  const byItem: PostOfCalendar = (posts) => posts.find((post) => post.queueItem !== undefined && post.queueItem === text('item'))
  switch (pathname) {
    case '/api/schedule': return { action: 'publish', find: byPost }
    case '/api/schedule/move': return { action: 'move', find: byItem }
    case '/api/unschedule': return { action: 'unschedule', find: byItem }
    case '/api/publication/record': return { action: 'markPublished', find: byItem }
    case '/api/publication/post/record': return { action: 'markPublished', find: byPost }
  }
  return undefined
}

/**
 * Why the post does not offer the write's action, as its offers say; undefined
 * when it does, or when the calendar does not hold it: the scheduler and the
 * recorder then refuse it with their own reason. What the calendar cannot see
 * (containers.json) they still check when they write.
 */
async function offerRefusal(pathname: string, body: Record<string, unknown>, offered: CalendarSource): Promise<string | undefined> {
  const action = actionOf(pathname, body)
  if (!action) return undefined
  const offer = action.find((await offered()).posts)?.offers?.[action.action]
  return offer && !offer.ok ? offer.reason : undefined
}

/** The posts of `POST /api/schedule/batch`, undefined when they are not a list of `{ post, at, options? }`. */
function batchRequests(value: unknown): BatchRequest[] | undefined {
  if (!Array.isArray(value)) return undefined
  const requests: BatchRequest[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return undefined
    const { post, at, options } = entry as { post?: unknown; at?: unknown; options?: unknown }
    if (typeof post !== 'string' || typeof at !== 'string') return undefined
    requests.push({ post, at, ...(options !== undefined && { options }) })
  }
  return requests
}
