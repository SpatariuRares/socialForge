import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { emptyCalendar, type CalendarSource } from './calendar'

export interface StudioServerOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
  /** Where calendar data comes from. Defaults to an empty calendar. */
  loadCalendar?: CalendarSource
  /**
   * The image file that shows a post, by its id, for `GET /api/preview?id=`.
   * It must return only files inside the configured folders (see
   * `previewFinder` in `server/details.ts`). Without it every preview is 404.
   */
  loadPreview?: (id: string) => Promise<string | undefined>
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
  const loadPreview = options.loadPreview ?? (async () => undefined)

  return createServer((request, response) => {
    handle(request, response, root, loadCalendar, loadPreview).catch(() => {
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
  loadPreview: (id: string) => Promise<string | undefined>,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')

  if (url.pathname === '/api/calendar' && request.method === 'GET') {
    sendJson(response, 200, await loadCalendar())
    return
  }
  if (url.pathname === '/api/preview' && request.method === 'GET') {
    const path = await loadPreview(url.searchParams.get('id') ?? '')
    if (path === undefined) return sendNotFound(response)
    return sendFile(response, path)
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
