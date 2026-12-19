import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { emptyCalendar, type CalendarSource } from './calendar'

export interface StudioServerOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
  /** Where calendar data comes from. Defaults to an empty calendar. */
  loadCalendar?: CalendarSource
  /** The preview image file of a candidate id (see `server/candidates/preview.ts`). */
  findPreview?: (id: string) => Promise<string | undefined>
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
}

export function createStudioServer(options: StudioServerOptions): Server {
  const root = resolve(options.staticDir)
  const loadCalendar = options.loadCalendar ?? emptyCalendar

  return createServer((request, response) => {
    handle(request, response, root, loadCalendar, options.findPreview).catch(() => {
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
  findPreview?: (id: string) => Promise<string | undefined>,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')

  if (url.pathname === '/api/calendar' && request.method === 'GET') {
    sendJson(response, 200, await loadCalendar())
    return
  }
  const preview = /^\/api\/candidates\/([^/]+)\/preview$/.exec(url.pathname)
  if (preview && request.method === 'GET') {
    await servePreview(response, preview[1], findPreview)
    return
  }
  if (url.pathname.startsWith('/api/')) {
    sendJson(response, 404, { error: 'Not found' })
    return
  }

  await serveStatic(response, root, url.pathname)
}

async function serveStatic(response: ServerResponse, root: string, pathname: string): Promise<void> {
  let relativePath: string
  try {
    relativePath = decodeURIComponent(pathname)
  } catch {
    return sendNotFound(response)
  }
  if (relativePath.endsWith('/')) relativePath += 'index.html'

  const filePath = normalize(join(root, relativePath))
  if (filePath !== root && !filePath.startsWith(root + sep)) return sendNotFound(response)

  try {
    const body = await readFile(filePath)
    const type = contentTypes[extname(filePath)] ?? 'application/octet-stream'
    response.writeHead(200, { 'content-type': type })
    response.end(body)
  } catch {
    sendNotFound(response)
  }
}

/** A candidate's preview image, found by its id only: the request never names a path. */
async function servePreview(
  response: ServerResponse,
  segment: string,
  findPreview?: (id: string) => Promise<string | undefined>,
): Promise<void> {
  let id: string
  try {
    id = decodeURIComponent(segment)
  } catch {
    return sendNotFound(response)
  }
  const file = findPreview && (await findPreview(id))
  if (!file) return sendNotFound(response)
  const body = await readFile(file)
  response.writeHead(200, { 'content-type': contentTypes[extname(file)] ?? 'application/octet-stream' })
  response.end(body)
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function sendNotFound(response: ServerResponse): void {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  response.end('Not found')
}
