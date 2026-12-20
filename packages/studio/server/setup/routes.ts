/**
 * The routes that set the profiles up, shared by every profile:
 *
 * - `GET /api/setup`: the profiles kept by Studio (never a key) and this machine's time zone;
 * - `POST /api/setup/folders` `{ path?, typed? }`: the folders inside one folder, for the folder picker;
 * - `POST /api/setup/detect` `{ path }`: the folders of a project, where ReelForge puts them;
 * - `POST /api/setup/profiles` `{ profile }`: add a profile;
 * - `POST /api/setup/profiles/<id>` `{ profile }`: edit it;
 * - `POST /api/setup/profiles/<id>/remove`: remove it and forget its keys.
 *
 * They reveal and change folders of this machine, so every one of them, the
 * reads too, answers Studio's own page on this machine only (`localWriteRefusal`).
 * When the environment sets the profiles up, they are read there and every change is refused.
 */
import { homedir } from 'node:os'
import { localWriteRefusal, readJsonBody, sendJson, type AreaRoutes } from '../http'
import type { SetupState } from '../../shared/setup'
import { detectProject } from './detect'
import { listFolders } from './folders'
import type { ProfileRegistry } from './registry'

const MAX_BODY = 64 * 1024
const PROFILE = /^\/api\/setup\/profiles\/([^/]+)(\/remove)?$/

export interface SetupRoutesOptions {
  /** The top of the folder picker; the user's home folder by default. */
  home?: string
}

/** Setup when the environment sets the profiles up: nothing to change here. */
export const envSetup = (timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone): Pick<ProfileRegistry, 'state'> => ({
  state: (): SetupState => ({ managed: 'env', profiles: [], timeZone }),
})

export function setupRoutes(registry: Pick<ProfileRegistry, 'state'> & Partial<ProfileRegistry>, options: SetupRoutesOptions = {}): AreaRoutes {
  const home = options.home ?? homedir()
  return async (request, response, url) => {
    if (!url.pathname.startsWith('/api/setup')) return false
    const refused = localWriteRefusal(request, 'Setup')
    if (refused) {
      sendJson(response, 403, { error: refused })
      return true
    }
    if (url.pathname === '/api/setup') {
      if (request.method === 'GET') sendJson(response, 200, registry.state())
      else sendJson(response, 404, { error: 'Not found' })
      return true
    }
    if (request.method !== 'POST') {
      sendJson(response, 404, { error: 'Not found' })
      return true
    }
    if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) {
      sendJson(response, 415, { error: 'Send application/json' })
      return true
    }
    const body = await readJsonBody(request, MAX_BODY)
    if (body === undefined) {
      sendJson(response, 400, { error: 'The body is not a JSON object' })
      return true
    }
    const path = typeof body.path === 'string' && body.path.trim() !== '' ? body.path.trim() : undefined

    if (url.pathname === '/api/setup/folders') {
      try {
        sendJson(response, 200, await listFolders({ home, path, typed: body.typed === true }))
      } catch (error) {
        sendJson(response, 400, { error: (error as Error).message })
      }
      return true
    }
    if (url.pathname === '/api/setup/detect') {
      try {
        if (!path) throw new Error('Choose the project folder')
        sendJson(response, 200, await detectProject(path))
      } catch (error) {
        sendJson(response, 400, { error: (error as Error).message })
      }
      return true
    }
    if (!registry.add || !registry.update || !registry.remove) {
      sendJson(response, 409, { error: 'The profiles come from the environment settings (STUDIO_*): change them there and restart Studio' })
      return true
    }
    if (url.pathname === '/api/setup/profiles') {
      const outcome = await registry.add(body)
      sendJson(response, outcome.status, outcome.body)
      return true
    }
    const match = PROFILE.exec(url.pathname)
    if (!match) {
      sendJson(response, 404, { error: 'Not found' })
      return true
    }
    const id = decodeURIComponent(match[1])
    const outcome = match[2] ? await registry.remove(id) : await registry.update(id, body)
    sendJson(response, outcome.status, outcome.body)
    return true
  }
}
