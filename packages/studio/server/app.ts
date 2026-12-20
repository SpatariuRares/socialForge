/**
 * The Studio server: the routes of each area, then the web app. Each area
 * owns its routes under `server/<area>/`; only Publishing has some so far.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join, normalize, resolve, sep } from 'node:path'
import { areaOfPath } from '../shared/areas'
import { sendFile, sendJson, sendNotFound, type AreaRoutes } from './http'
import { publishingRoutes, type PublishingOptions } from './publishing/routes'

export interface StudioServerOptions extends PublishingOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
}

export function createStudioServer(options: StudioServerOptions): Server {
  const root = resolve(options.staticDir)
  const areas: AreaRoutes[] = [publishingRoutes(options)]

  return createServer((request, response) => {
    handle(request, response, root, areas).catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
}

async function handle(request: IncomingMessage, response: ServerResponse, root: string, areas: AreaRoutes[]): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')

  for (const routes of areas) {
    if (await routes(request, response, url)) return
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
  // Every area route is a page of the web app, which picks the area's screen.
  if (areaOfPath(relativePath)) relativePath = '/index.html'
  else if (relativePath.endsWith('/')) relativePath += 'index.html'
  // Browsers ask for /favicon.ico on their own: answer with the SVG icon.
  if (relativePath === '/favicon.ico') relativePath = '/favicon.svg'

  const filePath = normalize(join(root, relativePath))
  if (filePath !== root && !filePath.startsWith(root + sep)) return sendNotFound(response)

  await sendFile(response, filePath)
}
