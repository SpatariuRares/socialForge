/**
 * The routes of a profile's R2 keys:
 *
 * - `GET /api/credentials`: where the keys come from and whether scheduling is connected, never the keys;
 * - `POST /api/credentials` `{ accessKeyId, secretAccessKey }`: test them on both buckets, keep them, connect;
 * - `POST /api/credentials/remove`: forget them and disconnect.
 *
 * The two writes answer only Studio's own page on this machine, behind the
 * same checks as scheduling (`localWriteRefusal`).
 */
import { localWriteRefusal, readJsonBody, sendJson, type AreaRoutes } from '../http'
import type { R2Connection } from './connection'

const MAX_BODY = 4 * 1024

export function credentialsRoutes(connection: R2Connection): AreaRoutes {
  return async (request, response, url) => {
    if (url.pathname === '/api/credentials' && request.method === 'GET') {
      sendJson(response, 200, connection.status())
      return true
    }
    if (url.pathname !== '/api/credentials' && url.pathname !== '/api/credentials/remove') return false
    if (request.method !== 'POST') {
      sendJson(response, 404, { error: 'Not found' })
      return true
    }
    const refused = localWriteRefusal(request, 'Key entry')
    if (refused) {
      sendJson(response, 403, { error: refused })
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
    const outcome = url.pathname === '/api/credentials' ? await connection.save(body) : await connection.remove()
    sendJson(response, outcome.status, outcome.body)
    return true
  }
}
