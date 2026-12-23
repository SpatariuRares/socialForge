/** The routes of the Analytics area: `GET /api/analytics`, the readings of the profile's posts. */
import { sendJson, type AreaRoutes } from '../http'
import { readAnalytics, type AnalyticsConfig } from './insights'

export function analyticsRoutes(config: () => AnalyticsConfig | undefined): AreaRoutes {
  return async (request, response, url) => {
    if (url.pathname !== '/api/analytics' || request.method !== 'GET') return false
    sendJson(response, 200, await readAnalytics(config()))
    return true
  }
}
