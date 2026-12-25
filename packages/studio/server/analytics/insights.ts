/**
 * The Analytics area: the Instagram readings of the profile's posts, read
 * from the `insights.json` beside each post (contracts/insights). A post
 * folder is found as `forge-analytics report` finds it: in a stateless
 * folder (`<content>/<post>/insights.json`) or in a state folder
 * (`<content>/<state>/<post>/insights.json`). Nothing is written.
 *
 * Each entry of a file (`reel`, `carousel`, `image`) is one row, with its
 * latest reading. A file that cannot be read is listed in the problems and
 * the other posts are still shown.
 */
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import type { AnalyticsData, AnalyticsPost, AnalyticsProblem } from '../../shared/analytics'
import { ANALYTICS_FORMATS } from '../../shared/analytics'
import { readInsights, INSIGHTS_FILE } from '../publishing/insightsFile'

/** Where a profile's posts are: its content folder, and the posts published outside it. */
export interface AnalyticsConfig {
  contentDir: string
  /** The rows of the off-plan posts (published on Instagram, no post folder), from the collector's readings. */
  offPlan?: () => Promise<{ posts: AnalyticsPost[]; problems: AnalyticsProblem[] }>
  /** The profile's IANA time zone: the weekly report's weeks and days are read on it. */
  timeZone?: string
  /** The Instagram handle, without `@`, named in the weekly brief. */
  handle?: string
  /** Today, `YYYY-MM-DD`, in the profile's time zone; the weekly report opens on the week before. */
  today?: () => string
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const DAY = /^[1-9][0-9]*$/

async function folders(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules').map((entry) => entry.name).sort()
  } catch {
    return []
  }
}

async function hasInsights(dir: string): Promise<boolean> {
  try {
    return (await readdir(dir)).includes(INSIGHTS_FILE)
  } catch {
    return false
  }
}

/** The post folders with an `insights.json`, relative to the content folder. */
async function insightFolders(contentDir: string): Promise<string[]> {
  const found: string[] = []
  for (const name of await folders(contentDir)) {
    const dir = join(contentDir, name)
    if (await hasInsights(dir)) {
      found.push(name)
      continue
    }
    for (const post of await folders(dir)) if (await hasInsights(join(dir, post))) found.push(`${name}/${post}`)
  }
  return found
}

/** The rows of one `insights.json`: one per entry, with its latest reading; or why the file is refused. */
export function postsOf(path: string, insights: Record<string, unknown>): { posts: AnalyticsPost[]; problem?: string } {
  const posts: AnalyticsPost[] = []
  for (const format of ANALYTICS_FORMATS) {
    const entry = insights[format]
    if (entry === undefined) continue
    if (!isObject(entry)) return { posts: [], problem: `the ${format} entry is not an object` }
    const readings = entry.readings ?? {}
    if (!isObject(readings)) return { posts: [], problem: `the ${format} readings are not an object` }
    const days = Object.keys(readings).filter((day) => DAY.test(day)).map(Number).sort((a, b) => a - b)
    const day = days.at(-1)
    const reading = day === undefined ? undefined : readings[String(day)]
    const byDay: Record<string, Record<string, number | null>> = {}
    for (const each of days) {
      const found = readings[String(each)]
      if (isObject(found) && isObject(found.metrics)) byDay[String(each)] = numbers(found.metrics)
    }
    const metrics = day === undefined ? {} : (byDay[String(day)] ?? {})
    posts.push({
      path,
      format,
      ...(typeof entry.permalink === 'string' && { permalink: entry.permalink }),
      ...(typeof entry.published === 'string' && { published: entry.published }),
      ...(typeof entry.hook === 'string' && { hook: entry.hook }),
      days,
      ...(day !== undefined && { day }),
      ...(isObject(reading) && typeof reading.at === 'string' && { at: reading.at }),
      metrics,
      readings: byDay,
    })
  }
  return { posts }
}

/** The metrics of a reading that are numbers or null. */
function numbers(metrics: Record<string, unknown>): Record<string, number | null> {
  const kept: Record<string, number | null> = {}
  for (const [name, value] of Object.entries(metrics)) if (typeof value === 'number' || value === null) kept[name] = value
  return kept
}

/** The readings of every post of the profile, newest published first. */
export async function readAnalytics(config: AnalyticsConfig | undefined): Promise<AnalyticsData> {
  if (!config) return { configured: false, reason: 'This profile has no content folder: set it in Settings to see its posts.', posts: [], problems: [] }
  const posts: AnalyticsPost[] = []
  const problems: AnalyticsProblem[] = []
  for (const path of await insightFolders(config.contentDir)) {
    const read = await readInsights(join(config.contentDir, path))
    if (!read.ok) {
      problems.push({ path: `${path}/${INSIGHTS_FILE}`, reason: read.reason })
      continue
    }
    const rows = postsOf(path, read.insights)
    if (rows.problem) problems.push({ path: `${path}/${INSIGHTS_FILE}`, reason: rows.problem })
    else posts.push(...rows.posts)
  }
  if (config.offPlan) {
    try {
      const offPlan = await config.offPlan()
      posts.push(...offPlan.posts)
      problems.push(...offPlan.problems)
    } catch (error) {
      problems.push({ path: 'instagram', reason: `the posts published outside Studio were not read: ${(error as Error).message}` })
    }
  }
  posts.sort((a, b) => (b.published ?? '').localeCompare(a.published ?? '') || a.path.localeCompare(b.path))
  return { configured: true, posts, problems }
}
