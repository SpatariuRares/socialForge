/**
 * The weekly report of a profile: each post published in one week (Monday
 * to Sunday, in the profile's time zone) beside the account's median. The
 * median is taken over the posts of the same format published before that
 * week, read on the same checkpoint day, so posts compare at the same age
 * and a past week reads the same when newer posts come out.
 */
import type { AnalyticsFormat, AnalyticsPost } from './analytics'

export interface WeeklyMetric {
  value: number
  /** The account's median, when enough posts came before. */
  median?: number
  /** `value ÷ median`, two decimals: 1.5 is 50% above. */
  ratio?: number
  /** How many earlier posts had this metric on that day: the median needs at least MIN_BASELINE. */
  count: number
}

export interface WeeklyRow {
  path: string
  format: AnalyticsFormat
  permalink?: string
  published: string
  /** The first line of the hook, as the feed shows it. */
  hook?: string
  /** The checkpoint day the post and its median are read on. */
  day: number
  /** How many earlier posts of the same format were read on that day; each metric counts its own (`count`). */
  baseline: number
  metrics: Partial<Record<string, WeeklyMetric>>
}

/** A post of the week Instagram has no reading of yet. */
export interface UnreadPost {
  path: string
  format: AnalyticsFormat
  published: string
}

export interface WeeklyReport {
  week: { start: string; end: string }
  /** The posts of the week with a reading, in publishing order. */
  rows: WeeklyRow[]
  unread: UnreadPost[]
}

export interface WeeklyOptions {
  /** Any day of the week, `YYYY-MM-DD`. */
  week: string
  /** The profile's IANA time zone; this machine's without one. */
  timeZone?: string
}

const DAY_MS = 86_400_000

/** The Monday and Sunday of the week that holds `day`. */
function weekOf(day: string): { start: string; end: string } {
  const [year, month, date] = day.split('-').map(Number)
  const noon = Date.UTC(year, month - 1, date, 12)
  const fromMonday = (new Date(noon).getUTCDay() + 6) % 7
  const iso = (instant: number) => new Date(instant).toISOString().slice(0, 10)
  return { start: iso(noon - fromMonday * DAY_MS), end: iso(noon + (6 - fromMonday) * DAY_MS) }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/

/** The calendar day of `published` in `zone`, `YYYY-MM-DD`: a day without a time is that day; an unreadable time is undefined. */
function dayIn(published: string, zone: string | undefined): string | undefined {
  if (DATE_ONLY.test(published)) return published
  const instant = new Date(published)
  if (Number.isNaN(instant.getTime())) return undefined
  if (!zone) {
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${instant.getFullYear()}-${pad(instant.getMonth() + 1)}-${pad(instant.getDate())}`
  }
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(instant)
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const round2 = (value: number) => Math.round(value * 100) / 100

type Metrics = Record<string, number | null>
const read = (metrics: Metrics, name: string) => (typeof metrics[name] === 'number' ? (metrics[name] as number) : undefined)

/** Likes, comments, saves and shares: Instagram's total when it gave one, else their sum. */
function interactions(metrics: Metrics): number | undefined {
  const total = read(metrics, 'total_interactions')
  if (total !== undefined) return total
  const parts = ['likes', 'comments', 'saved', 'shares'].map((name) => read(metrics, name))
  return parts.some((part) => part !== undefined) ? parts.reduce<number>((sum, part) => sum + (part ?? 0), 0) : undefined
}

/** The metrics of the report, in order, each read from one reading. */
export const WEEKLY_METRICS: { key: string; label: string; unit?: '%' | 's'; value: (metrics: Metrics) => number | undefined }[] = [
  { key: 'views', label: 'Views', value: (m) => read(m, 'views') },
  { key: 'reach', label: 'Reach', value: (m) => read(m, 'reach') },
  { key: 'saved', label: 'Saves', value: (m) => read(m, 'saved') },
  { key: 'shares', label: 'Shares', value: (m) => read(m, 'shares') },
  { key: 'interactions', label: 'Interactions', value: interactions },
  {
    key: 'engagement',
    label: 'Engagement',
    unit: '%',
    value: (m) => {
      const reach = read(m, 'reach')
      const total = interactions(m)
      return reach && total !== undefined ? Math.round((total / reach) * 1000) / 10 : undefined
    },
  },
  { key: 'follows', label: 'Follows', value: (m) => read(m, 'follows') },
  {
    key: 'watch',
    label: 'Avg watch',
    unit: 's',
    value: (m) => {
      const ms = read(m, 'ig_reels_avg_watch_time')
      return ms === undefined ? undefined : Math.round(ms / 100) / 10
    },
  },
]

/** Fewer earlier posts than this give no median: one or two posts are not the account's usual. */
export const MIN_BASELINE = 3

export function weeklyReport(posts: AnalyticsPost[], options: WeeklyOptions): WeeklyReport {
  const week = weekOf(options.week)
  const dated = posts.flatMap((post) => {
    const day = post.published ? dayIn(post.published, options.timeZone) : undefined
    return day ? [{ post, day }] : []
  })
  const rows: WeeklyRow[] = []
  const unread: UnreadPost[] = []
  const inWeek = dated
    .filter(({ day }) => day >= week.start && day <= week.end)
    .sort((a, b) => Date.parse(a.post.published!) - Date.parse(b.post.published!) || a.post.path.localeCompare(b.post.path))
  for (const { post } of inWeek) {
    if (post.day === undefined) {
      unread.push({ path: post.path, format: post.format, published: post.published! })
      continue
    }
    const reading = post.readings?.[String(post.day)] ?? post.metrics
    const earlier = dated
      .filter((other) => other.post.format === post.format && other.day < week.start)
      .map((other) => other.post.readings?.[String(post.day)])
      .filter((metrics): metrics is Record<string, number | null> => metrics !== undefined)
    const metrics: WeeklyRow['metrics'] = {}
    for (const metric of WEEKLY_METRICS) {
      const value = metric.value(reading)
      if (value === undefined) continue
      const values = earlier.map(metric.value).filter((other): other is number => other !== undefined)
      const middle = values.length >= MIN_BASELINE ? median(values) : undefined
      metrics[metric.key] = { value, ...(middle !== undefined && { median: middle, ...(middle > 0 && { ratio: round2(value / middle) }) }), count: values.length }
    }
    rows.push({
      path: post.path,
      format: post.format,
      ...(post.permalink && { permalink: post.permalink }),
      published: post.published!,
      ...(post.hook && { hook: post.hook.split('\n')[0] }),
      day: post.day,
      baseline: earlier.length,
      metrics,
    })
  }
  return { week, rows, unread }
}

/** The Monday of the last full week before `today` (`YYYY-MM-DD`): the week a report opens on. */
export function lastFullWeek(today: string): string {
  const { start } = weekOf(today)
  const [year, month, date] = start.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date, 12) - 7 * DAY_MS).toISOString().slice(0, 10)
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function shortDate(published: string, zone: string | undefined): string {
  const [year, month, date] = (dayIn(published, zone) ?? published.slice(0, 10)).split('-').map(Number)
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()]} ${date} ${MONTHS[month - 1]}`
}

/** A metric's value as the report reads it: `16%`, `6 s`, `1200`. */
export function showMetric(key: string, value: number): string {
  const unit = WEEKLY_METRICS.find((metric) => metric.key === key)?.unit
  return unit === '%' ? `${value}%` : unit === 's' ? `${value} s` : String(value)
}

/** How many posts of the report have a number without a median: fewer earlier posts had it than a median needs. */
export function withoutMedian(report: WeeklyReport): number {
  return report.rows.filter((row) => Object.values(row.metrics).some((metric) => metric && metric.median === undefined)).length
}

/** The warning for posts with numbers without a median: `1 post has numbers without a median: …`. */
export function noMedianWarning(count: number): string {
  return `${count} ${count === 1 ? 'post has' : 'posts have'} numbers without a median: fewer than ${MIN_BASELINE} earlier posts of ${count === 1 ? 'its' : 'their'} format had them on the same day.`
}

/** `×1.5`: a ratio to the median. */
export const showRatio = (ratio: number) => `×${ratio}`

export interface BriefOptions {
  /** The Instagram handle, without `@`. */
  handle?: string
  timeZone?: string
}

/**
 * The weekly report as a brief for an AI model: what to analyse, each post
 * with its metrics beside the account's median, then the report as JSON.
 */
export function weeklyBrief(report: WeeklyReport, options: BriefOptions = {}): string {
  const who = options.handle ? `@${options.handle}, ` : ''
  const lines = [
    `# Weekly report: ${who}${report.week.start} to ${report.week.end}`,
    '',
    'You are analysing one week of Instagram posts of this account.',
    `Each post is compared with the median of the earlier posts of the same format, read on the same day after publishing (day 2, 7 or 28). A ratio of ×1.5 is 50% above the account's usual; a median needs at least ${MIN_BASELINE} earlier posts.`,
    'Say what worked, what did not, and what to try next week. Tie each point to a post and its numbers; name the hook, format or day when they explain the difference. Do not invent numbers that are not below.',
    '',
  ]
  const missing = withoutMedian(report)
  if (missing > 0) lines.push(`Warning: ${noMedianWarning(missing)} For such a post, read its numbers alone: do not call it above or below the account's usual.`, '')
  if (report.rows.length === 0) lines.push('No post of this week has a reading yet.', '')
  for (const row of report.rows) {
    lines.push(`## ${row.path} (${row.format}, ${shortDate(row.published, options.timeZone)}, read on day ${row.day}, ${row.baseline} earlier posts read that day)`, '')
    if (row.hook) lines.push(`Hook: ${row.hook}`)
    if (row.permalink) lines.push(`Link: ${row.permalink}`)
    lines.push('', '| Metric | Value | Median | Ratio | Earlier posts |', '| --- | --- | --- | --- | --- |')
    for (const metric of WEEKLY_METRICS) {
      const entry = row.metrics[metric.key]
      if (!entry) continue
      const median = entry.median === undefined ? '–' : showMetric(metric.key, entry.median)
      const ratio = entry.ratio === undefined ? '–' : showRatio(entry.ratio)
      lines.push(`| ${metric.label} | ${showMetric(metric.key, entry.value)} | ${median} | ${ratio} | ${entry.count} |`)
    }
    lines.push('')
  }
  if (report.unread.length > 0) lines.push(`Not read yet: ${report.unread.map((post) => `${post.path} (${post.format})`).join(', ')}`, '')
  lines.push('The same report as JSON:', '', '```json', JSON.stringify(report, null, 2), '```', '')
  return lines.join('\n')
}
