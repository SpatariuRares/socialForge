import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { emptyCalendar, type CalendarSource } from './calendar'

export interface StudioServerOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
  /** Where calendar data comes from. Defaults to an empty calendar. */
  loadCalendar?: CalendarSource
}

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
}

export function createStudioServer(options: StudioServerOptions): Server {
  const root = resolve(options.staticDir)
  const loadCalendar = options.loadCalendar ?? emptyCalendar

  return createServer((request, response) => {
    handle(request, response, root, loadCalendar).catch(() => {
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
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')

  if (url.pathname === '/api/calendar' && request.method === 'GET') {
    sendJson(response, 200, await loadCalendar())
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
  // Browsers ask for /favicon.ico on their own: answer with the SVG icon.
  if (relativePath === '/favicon.ico') relativePath = '/favicon.svg'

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

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

function sendNotFound(response: ServerResponse): void {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  response.end('Not found')
}
