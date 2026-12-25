/**
 * The routes of the Analytics area: `GET /api/analytics`, the readings of
 * the profile's posts, and `GET /api/analytics/week?week=YYYY-MM-DD`, the
 * weekly report of the week holding that day (the last full week without
 * one) with its brief for an AI model.
 */
import { sendJson, type AreaRoutes } from '../http'
import { readAnalytics, type AnalyticsConfig } from './insights'
import { lastFullWeek, weeklyBrief, weeklyReport } from '../../shared/weeklyReport'
import { todayIn } from '../../shared/timeZone'

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

/** Whether `value` is a real calendar day, `YYYY-MM-DD`. */
function isDay(value: string): boolean {
  const match = DATE.exec(value)
  if (!match) return false
  const [year, month, day] = match.slice(1).map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
}

export function analyticsRoutes(config: () => AnalyticsConfig | undefined): AreaRoutes {
  return async (request, response, url) => {
    if (request.method !== 'GET') return false
    if (url.pathname === '/api/analytics') {
      sendJson(response, 200, await readAnalytics(config()))
      return true
    }
    if (url.pathname !== '/api/analytics/week') return false
    const asked = url.searchParams.get('week')
    if (asked !== null && !isDay(asked)) {
      sendJson(response, 400, { error: `«${asked}» is not a day: pass week=YYYY-MM-DD, any day of the week` })
      return true
    }
    const current = config()
    const data = await readAnalytics(current)
    const timeZone = current?.timeZone
    const week = asked ?? lastFullWeek(current?.today?.() ?? todayIn(timeZone))
    const report = weeklyReport(data.posts, { week, timeZone })
    sendJson(response, 200, {
      configured: data.configured,
      ...(data.reason && { reason: data.reason }),
      report,
      brief: weeklyBrief(report, { handle: current?.handle, timeZone }),
      problems: data.problems,
    })
    return true
  }
}
