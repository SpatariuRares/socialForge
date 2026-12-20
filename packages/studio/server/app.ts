/**
 * The Studio server: the routes of each area, then the web app. Each area
 * owns its routes under `server/<area>/`; only Publishing has some so far.
 *
 * Every profile (`server/profiles.ts`) has its own routes under
 * `/api/p/<profile>/`, built from its own options: nothing a request to one
 * profile reads or writes belongs to another. `GET /api/profiles` lists them.
 * With a single profile its routes answer without the prefix too, as they
 * always did.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join, normalize, resolve, sep } from 'node:path'
import { areaOfPath } from '../shared/areas'
import type { ProfileSummary } from '../shared/calendar'
import { sendFile, sendJson, sendNotFound, type AreaRoutes } from './http'
import { publishingRoutes, type PublishingOptions } from './publishing/routes'
import type { R2Connection } from './credentials/connection'
import { credentialsRoutes } from './credentials/routes'

/** A profile the server serves, with the options of its areas. */
export interface StudioProfile extends ProfileSummary {
  publishing: PublishingOptions
  /** Its R2 keys (`server/credentials/`): when they change, its Publishing is served anew. */
  credentials?: R2Connection
}

export interface StudioServerOptions extends PublishingOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
  /** The profiles served. Without them, one `default` profile from the Publishing options above. */
  profiles?: StudioProfile[]
}

interface ServedProfile {
  summary: ProfileSummary
  areas: AreaRoutes[]
}

const PROFILE_PATH = /^\/api\/p\/([^/]+)(\/.*)$/

export function createStudioServer(options: StudioServerOptions): Server {
  const root = resolve(options.staticDir)
  const profiles = options.profiles ?? [{ id: 'default', label: 'Studio', publishing: options }]
  const served = new Map<string, ServedProfile>(profiles.map((profile) => [profile.id, serve(profile)]))

  return createServer((request, response) => {
    handle(request, response, root, served).catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
}

function serve({ id, label, publishing, credentials }: StudioProfile): ServedProfile {
  let routes = publishingRoutes(publishing)
  // Keys saved or removed: the profile's Publishing is rebuilt, scheduling connects or disconnects.
  credentials?.onChange((next) => {
    routes = publishingRoutes(next)
  })
  const areas: AreaRoutes[] = [(request, response, url) => routes(request, response, url)]
  if (credentials) areas.unshift(credentialsRoutes(credentials))
  return { summary: { id, label }, areas }
}

async function handle(request: IncomingMessage, response: ServerResponse, root: string, profiles: Map<string, ServedProfile>): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')

  if (url.pathname === '/api/profiles' && request.method === 'GET') {
    sendJson(response, 200, { profiles: [...profiles.values()].map((profile) => profile.summary) })
    return
  }
  // The profile of the request, and the area path inside it: `/api/p/spati/calendar` is `/api/calendar` of spati.
  const prefixed = PROFILE_PATH.exec(url.pathname)
  const profile = prefixed ? profiles.get(prefixed[1]) : profiles.size === 1 ? [...profiles.values()][0] : undefined
  if (profile) {
    const inner = new URL(url)
    if (prefixed) inner.pathname = `/api${prefixed[2]}`
    for (const routes of profile.areas) {
      if (await routes(request, response, inner)) return
    }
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
