/**
 * The Studio server: the routes of each area, then the web app. Each area
 * owns its routes under `server/<area>/`: Publishing, the Idea Lake
 * (`server/ideas/`), Analytics (`server/analytics/`) and Voice (`server/voice/`).
 *
 * Every profile (`server/profiles.ts`) has its own routes under
 * `/api/p/<profile>/`, built from its own options: nothing a request to one
 * profile reads or writes belongs to another. `GET /api/profiles` lists them.
 * With a single profile its routes answer without the prefix too, as they
 * always did.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { join, normalize, resolve, sep } from 'node:path'
import { areaOfPath, isSettingsPath } from '../shared/areas'
import type { ProfileSummary } from '../shared/calendar'
import { localWriteRefusal, sendFile, sendJson, sendNotFound, type AreaRoutes } from './http'
import { publishingRoutes, type PublishingOptions } from './publishing/routes'
import type { R2Connection } from './credentials/connection'
import { credentialsRoutes } from './credentials/routes'
import { ideaLakeRoutes } from './ideas/routes'
import { analyticsRoutes } from './analytics/routes'
import { voiceRoutes } from './voice/routes'
import { voiceKey, type Voices } from './voice/service'
import { postChoices } from './ideas/postLinks'
import { withIdeasFollowing, type IdeasFollowing } from './ideas/followPublishing'
import { createVaultWriter } from './ideas/vaultWriter'
import { todayIn } from '../shared/timeZone'
import { ideaLakePathsRoutes } from './setup/ideaLake'
import type { IdeaLakePaths } from '../shared/setup'

/** A profile the server serves, with the options of its areas. */
export interface StudioProfile extends ProfileSummary {
  publishing: PublishingOptions
  /** Tied to both the account and project, private to the server. */
  voiceKey?: string
  /** Its R2 keys (`server/credentials/`): when they change, its Publishing is served anew. */
  credentials?: R2Connection
  /** The paths its Idea Lake reads and writes (`server/setup/ideaLake.ts`); none set when absent. */
  ideaLake?: IdeaLakePaths
}

/** Profiles that change while Studio runs: added, edited and removed in Settings (`server/setup/`). */
export interface ProfileSource {
  list(): StudioProfile[]
  /** Called after the list changed. */
  onChange(listener: () => void): void
}

export interface StudioServerOptions extends PublishingOptions {
  /** Folder holding the built web app (the Vite output). */
  staticDir: string
  /** The profiles served. Without them, one `default` profile from the Publishing options above. */
  profiles?: StudioProfile[] | ProfileSource
  voices?: Voices
  /** Routes that belong to no profile (the setup of the profiles), tried before the profiles' own. */
  routes?: AreaRoutes[]
  /** The Idea Lake paths of the `default` profile, without `profiles`. */
  ideaLake?: IdeaLakePaths
}

interface ServedProfile {
  summary: ProfileSummary
  areas: AreaRoutes[]
}

const PROFILE_PATH = /^\/api\/p\/([^/]+)(\/.*)$/

export function createStudioServer(options: StudioServerOptions): Server {
  const root = resolve(options.staticDir)
  const given = options.profiles ?? [{ id: 'default', label: 'Studio', publishing: options, ...(options.ideaLake && { ideaLake: options.ideaLake }) }]
  const source: ProfileSource = Array.isArray(given) ? { list: () => given, onChange: () => undefined } : given
  // A profile is served once: an edit gives a new profile object, served anew; the others keep theirs.
  const cache = new WeakMap<StudioProfile, ServedProfile>()
  const servedOf = (profile: StudioProfile) => cache.get(profile) ?? cache.set(profile, serve(profile, options.voices)).get(profile)!
  let served = new Map<string, ServedProfile>()
  const refresh = () => {
    served = new Map(source.list().map((profile) => [profile.id, servedOf(profile)]))
  }
  refresh()
  source.onChange(refresh)
  const shared = options.routes ?? []

  return createServer((request, response) => {
    handle(request, response, root, served, shared).catch(() => {
      if (!response.headersSent) response.writeHead(500)
      response.end()
    })
  })
}

function serve({ id, label, problem, publishing, credentials, ideaLake, voiceKey: key }: StudioProfile, voices?: Voices): ServedProfile {
  // The ideas follow the posts on every load of the calendar Publishing serves (`server/ideas/followPublishing.ts`).
  const writer = ideaLake?.ideas ? createVaultWriter(ideaLake.ideas, { vault: ideaLake.vault }) : undefined
  // The profile's today, for the Idea Lake's writes as for Publishing; this machine's date without one.
  const today = publishing.today ?? (() => todayIn(undefined))
  const following: IdeasFollowing | undefined = writer && { folder: ideaLake!.ideas!, writer, today, paths: ideaLake }
  const followed = (options: PublishingOptions): PublishingOptions =>
    options.loadCalendar ? { ...options, loadCalendar: withIdeasFollowing(options.loadCalendar, following) } : options
  let routes = publishingRoutes(followed(publishing))
  let current = publishing
  // Keys saved or removed: the profile's Publishing is rebuilt, scheduling connects or disconnects.
  credentials?.onChange((next) => {
    routes = publishingRoutes(followed(next))
    current = next
  })
  // An idea links the posts Publishing lists: its calendar's post folders and candidates.
  const choices = () => (current.loadCalendar ? postChoices(current.loadCalendar)() : Promise.resolve([]))
  // The ideas list first lets the ideas follow the calendar, as a load of Publishing would.
  const follow = async () => {
    const load = followed(current).loadCalendar
    if (load) await load()
  }
  const areas: AreaRoutes[] = [
    ideaLakeRoutes(ideaLake ?? {}, { today, postChoices: choices, follow, ...(writer && { writer }) }),
    (request, response, url) => routes(request, response, url),
    // The readings of the posts, from the content folder Publishing reads.
    analyticsRoutes(() => current.analytics),
  ]
  if (credentials) areas.unshift(credentialsRoutes(credentials))
  if (voices) areas.push(voiceRoutes(voices(key ?? voiceKey(id, label, ''))))
  areas.push(ideaLakePathsRoutes(ideaLake ?? {}))
  return { summary: { id, label, ...(problem && { problem }) }, areas }
}

async function handle(
  request: IncomingMessage,
  response: ServerResponse,
  root: string,
  profiles: Map<string, ServedProfile>,
  shared: AreaRoutes[],
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://localhost')
  // Reads too answer Studio's own page on this machine only; each writing route checks its own requests.
  if (url.pathname.startsWith('/api/') && (request.method === 'GET' || request.method === 'HEAD')) {
    const refused = localWriteRefusal(request, 'Studio')
    if (refused) return sendJson(response, 403, { error: refused })
  }
  for (const routes of shared) {
    if (await routes(request, response, url)) return
  }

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
  // Every area route, and Settings, is a page of the web app, which picks the screen.
  if (areaOfPath(relativePath) || isSettingsPath(relativePath)) relativePath = '/index.html'
  else if (relativePath.endsWith('/')) relativePath += 'index.html'
  // Browsers ask for /favicon.ico on their own: answer with the SVG icon.
  if (relativePath === '/favicon.ico') relativePath = '/favicon.svg'

  const filePath = normalize(join(root, relativePath))
  if (filePath !== root && !filePath.startsWith(root + sep)) return sendNotFound(response)

  await sendFile(response, filePath)
}
