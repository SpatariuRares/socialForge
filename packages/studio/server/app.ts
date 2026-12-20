import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { emptyCalendar, type CalendarSource } from './calendar'
import type { Scheduler } from './scheduling'
import { createPlanner, type Planner, type PlanningConfig } from './planning'

export interface StudioServerOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
  /** Where calendar data comes from. Defaults to an empty calendar. */
  loadCalendar?: CalendarSource
  /**
   * The preview image file of a post or a candidate, by its id, for
   * `GET /api/preview?id=` (see `server/preview.ts`). Without it every
   * preview is 404.
   */
  findPreview?: (id: string) => Promise<string | undefined>
  /**
   * Scheduling (see `server/scheduling/`), served by `/api/schedule*`,
   * `POST /api/unschedule`, `/api/publication/*` and `/api/cleanup*`.
   * Without it those routes are 404.
   */
  scheduler?: Scheduler
  /** Optional, independently enabled local editorial changes. */
  planning?: PlanningConfig
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
}

export function createStudioServer(options: StudioServerOptions): Server {
  const root = resolve(options.staticDir)
  const loadCalendar = options.loadCalendar ?? emptyCalendar
  const planner = options.planning && createPlanner(options.planning, loadCalendar)
  const findPreview = options.findPreview ?? (async () => undefined)

  return createServer((request, response) => {
    handle(request, response, root, planner?.load ?? loadCalendar, findPreview, options.scheduler, planner).catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  loadCalendar: CalendarSource,
  findPreview: (id: string) => Promise<string | undefined>,
  scheduler: Scheduler | undefined,
  planner: Planner | undefined,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')

  if ((scheduler && WRITE_ROUTES.some((prefix) => url.pathname.startsWith(prefix))) || (planner && url.pathname === '/api/plan')) {
    return handleWrites(request, response, url, scheduler, planner)
  }

  if (url.pathname === '/api/calendar' && request.method === 'GET') {
    sendJson(response, 200, await loadCalendar())
    return
  }
  if (url.pathname === '/api/preview' && request.method === 'GET') {
    // The request names an id only, never a path.
    const path = await findPreview(url.searchParams.get('id') ?? '')
    if (path === undefined) return sendNotFound(response)
    return sendFile(response, path)
  }
  if (url.pathname.startsWith('/api/')) {
    sendJson(response, 404, { error: 'Not found' })
    return
  }

  await serveStatic(response, root, url.pathname)
}

/** The routes that can write, served by `handleWrites` behind its checks. */
const WRITE_ROUTES = ['/api/schedule', '/api/unschedule', '/api/publication/', '/api/cleanup']

/** Days of free slots `GET /api/schedule/slots` suggests. */
const SLOT_DAYS = 7
/** The largest request body the scheduling routes read. */
const MAX_BODY = 16 * 1024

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
  scheduler?: Scheduler,
  planner?: Planner,
): Promise<void> {
  if (!isLoopback(request.socket.remoteAddress)) return sendJson(response, 403, { error: 'Scheduling answers this machine only' })
  const hosts = loopbackHosts(request.socket.localPort)
  if (!hosts.has(request.headers.host ?? '')) return sendJson(response, 403, { error: 'Scheduling answers a loopback host name only' })
  const origin = request.headers.origin
  if (origin !== undefined && !hosts.has(hostOf(origin) ?? '')) return sendJson(response, 403, { error: 'Cross-origin request' })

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
  const body = await readJsonBody(request)
  if (body === undefined) return sendJson(response, 400, { error: 'The body is not a JSON object' })
  const dispatch = () => applyWrite(response, url, body, scheduler, planner)
  return planner ? planner.run(dispatch) : dispatch()
}

async function applyWrite(
  response: ServerResponse,
  url: URL,
  body: Record<string, unknown>,
  scheduler?: Scheduler,
  planner?: Planner,
): Promise<void> {
  if (planner && url.pathname === '/api/plan') {
    const { status, body: result } = await planner.save(body)
    return sendJson(response, status, result)
  }
  if (!scheduler) return sendJson(response, 404, { error: 'Not found' })
  const text = (key: string) => (typeof body[key] === 'string' ? (body[key] as string) : '')

  if (url.pathname === '/api/schedule/check') return sendJson(response, 200, await scheduler.check(text('post'), text('at')))
  if (url.pathname === '/api/schedule') {
    const outcome = await scheduler.schedule(text('post'), text('at'))
    return sendJson(response, outcome.status === 'scheduled' ? 200 : 422, outcome)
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

function isLoopback(address: string | undefined): boolean {
  return address === '::1' || address?.startsWith('127.') === true || address?.startsWith('::ffff:127.') === true
}

/** The Host values a request to this machine on `port` carries. */
function loopbackHosts(port: number | undefined): Set<string> {
  return new Set(['127.0.0.1', 'localhost', '[::1]'].map((name) => `${name}:${port}`))
}

/** The `host:port` of an http Origin, with the port written out. */
function hostOf(origin: string): string | undefined {
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:') return undefined
    return `${url.hostname}:${url.port || '80'}`
  } catch {
    return undefined
  }
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) return undefined
    chunks.push(chunk as Buffer)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

async function serveStatic(response: ServerResponse, root: string, pathname: string): Promise<void> {
  let relativePath: string
  try {
    relativePath = decodeURIComponent(pathname)
  } catch {
    return sendNotFound(response)
  }
  if (relativePath.endsWith('/')) relativePath += 'index.html'
  // Browsers ask for /favicon.ico on their own: answer with the SVG icon.
  if (relativePath === '/favicon.ico') relativePath = '/favicon.svg'

  const filePath = normalize(join(root, relativePath))
  if (filePath !== root && !filePath.startsWith(root + sep)) return sendNotFound(response)

  await sendFile(response, filePath)
}

async function sendFile(response: ServerResponse, filePath: string): Promise<void> {
  try {
    const body = await readFile(filePath)
    const type = contentTypes[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
    response.writeHead(200, { 'content-type': type })
    response.end(body)
  } catch {
    sendNotFound(response)
  }
}


function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function sendNotFound(response: ServerResponse): void {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  response.end('Not found')
}
