/**
 * The Analytics rows of the off-plan posts: published on Instagram outside
 * Studio, so with no post folder and no `insights.json`. The collector
 * follows them like any post (`followList.ts`, `offPlanEntries`); their rows
 * come from its readings file in the private bucket, read only.
 */
import { FOLLOW_FORMATS } from '../../../../contracts/analytics/follow'
import { readReadings } from '../../../../contracts/analytics/readings'
import type { AnalyticsPost, AnalyticsProblem } from '../../shared/analytics'
import type { CalendarSource } from '../publishing/calendar'
import type { CollectedReadings } from '../publishing/collectedReadings'
import { postsOf } from './insights'

export function offPlanAnalytics(calendar: CalendarSource, readings: CollectedReadings) {
  return async (): Promise<{ posts: AnalyticsPost[]; problems: AnalyticsProblem[] }> => {
    const data = await calendar()
    const posts: AnalyticsPost[] = []
    const problems: AnalyticsProblem[] = []
    for (const post of data.posts) {
      if (!post.offPlan || post.published === undefined) continue
      const format = FOLLOW_FORMATS.find((candidate) => candidate === post.kind)
      if (format === undefined) continue
      const id = post.published.media
      let found: Record<string, unknown> = {}
      let published: string | undefined
      try {
        const text = await readings.read(id)
        if (text !== undefined) {
          const parsed = readReadings(text)
          if (!parsed.ok) problems.push({ path: readings.path(id), reason: parsed.reason })
          else if (parsed.file.id === id && parsed.file.format === format) {
            found = parsed.file.readings as unknown as Record<string, unknown>
            published = parsed.file.published
          }
        }
      } catch (error) {
        problems.push({ path: readings.path(id), reason: (error as Error).message })
      }
      const entry = {
        id,
        ...(post.published.permalink && { permalink: post.published.permalink }),
        published: published ?? post.date,
        hook: post.name,
        readings: found,
      }
      posts.push(...postsOf(post.cf, { [format]: entry }).posts)
    }
    return { posts, problems }
  }
}
