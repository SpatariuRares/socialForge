/**
 * The report: one row per post and kind, the selected reading of its
 * `insights.json` beside its creative choices and its reader test.
 */
import { readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { ReportError } from './errors.ts'
import { creativeWithoutHandoff, handoffFile, readCreative, type Creative } from './handoff.ts'
import { insightsFiles, isObject, isPositiveDay, loadInsights, publishedMoment, type Entry } from './insights.ts'

export { ReportError }

/** The version of the JSON output (contracts/insights/schema/report.schema.json). */
export const SCHEMA_VERSION = 1

export const COLUMNS = [
  'post', 'kind', 'model', 'published', 'weekday', 'hour', 'reading', 'hook', 'outfit', 'slides',
  'views', 'reach', 'saved', 'shares', 'interactions', 'saved_pct', 'shares_pct', 'avg_watch_s',
  'skip_pct', 'follows', 'profile_visits', 'reader_score', 'reader_below',
] as const

export type Column = (typeof COLUMNS)[number]
export type Row = Record<Column, unknown>

const RATE_COLUMNS = new Set<Column>(['saved_pct', 'shares_pct', 'avg_watch_s'])

export interface ReportOptions {
  content: string
  renders?: string
  states: string[]
  /** The checkpoint day as typed; without one, each entry's highest recorded day. */
  checkpoint?: string
  warn: (line: string) => void
}

export function parseCheckpoint(raw: string): number {
  if (!isPositiveDay(raw)) throw new ReportError(`«${raw}» is not a checkpoint: pass a positive integer day, such as 2, 7 or 28`)
  return Number(raw)
}

/** The rows of every `insights.json` under `content`, newest first (ties by post, then kind). */
export function report(options: ReportOptions): { checkpoint: number | null; rows: Row[] } {
  const checkpoint = options.checkpoint === undefined ? null : parseCheckpoint(options.checkpoint)
  const collected: { instant: number; row: Row }[] = []
  for (const path of insightsFiles(options.content, options.states)) {
    const data = loadInsights(path)
    const selected = Object.entries(data).flatMap(([kind, entry]) => {
      const days = Object.keys(entry.readings)
      if (days.length === 0) return []
      const day = checkpoint !== null ? String(checkpoint) : days.reduce((a, b) => (Number(b) > Number(a) ? b : a))
      const reading = entry.readings[day]
      if (!reading) return []
      return [{ kind, entry, day, moment: publishedMoment(path, kind, entry.published), metrics: reading.metrics }]
    })
    if (selected.length === 0) continue

    const post = basename(dirname(path))
    const file = handoffFile(options.renders, post)
    const shared = file ? readCreative(file) : undefined
    const reader = readerTest(dirname(path))
    for (const { kind, entry, day, moment, metrics } of selected) {
      const creative = shared ?? creativeWithoutHandoff((entry as Entry).hook)
      collected.push({ instant: moment.instant, row: { ...buildRow(path, post, kind, day, moment, metrics, creative), ...reader } })
    }
    if (!file) options.warn(`${path}: «${post}» has no Handoff (${options.renders ? join(options.renders, post, 'handoff.json') : 'no --renders given'}): reported with the hook of insights.json and no creative choices`)
  }
  collected.sort((a, b) => b.instant - a.instant || compare(a.row.post, b.row.post) || compare(a.row.kind, b.row.kind))
  return { checkpoint, rows: collected.map(({ row }) => row) }
}

function compare(a: unknown, b: unknown): number {
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0
}

function buildRow(path: string, post: string, kind: string, day: string, moment: ReturnType<typeof publishedMoment>, metrics: Record<string, unknown>, creative: Creative) {
  const number = (name: string) => metricNumber(path, kind, day, metrics, name)
  const reach = number('reach')
  const saved = number('saved')
  const shares = number('shares')
  const watch = number('ig_reels_avg_watch_time')
  return {
    post,
    kind,
    model: creative.model,
    published: moment.date,
    weekday: moment.weekday,
    hour: moment.hour,
    reading: Number(day),
    hook: creative.hook,
    outfit: creative.outfit,
    slides: creative.slides.join('-'),
    views: number('views'),
    reach,
    saved,
    shares,
    interactions: number('total_interactions'),
    saved_pct: saved !== null && reach ? round1((100 * saved) / reach) : null,
    shares_pct: shares !== null && reach ? round1((100 * shares) / reach) : null,
    avg_watch_s: watch !== null ? round1(watch / 1000) : null,
    skip_pct: number('reels_skip_rate'),
    follows: number('follows'),
    profile_visits: number('profile_visits'),
  }
}

function metricNumber(path: string, kind: string, day: string, metrics: Record<string, unknown>, name: string): number | null {
  const value = metrics[name]
  if (value === undefined || value === null) return null
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new ReportError(`${path}: «${kind}».readings.${day}.metrics.${name} must be a number or null`)
  return value
}

/**
 * Rounds to one decimal as today's report did (Python's `round`): on the
 * exact binary value, an exact tie going to the even tenth (2.25 -> 2.2).
 */
export function round1(value: number): number {
  const quarters = value * 4
  if (Number.isInteger(quarters) && quarters % 2 !== 0) {
    const tenths = Math.floor(value * 10)
    return (tenths % 2 === 0 ? tenths : tenths + 1) / 10
  }
  return Number(value.toFixed(1))
}

/** The reader score of the post in `folder` and whether its text was picked under the threshold, from its publication.json. */
function readerTest(folder: string): { reader_score: unknown; reader_below: unknown } {
  let found: unknown
  try {
    found = JSON.parse(readFileSync(join(folder, 'publication.json'), 'utf8'))
  } catch {
    found = undefined
  }
  const test = isObject(found) ? found.reader_test : undefined
  if (!isObject(test)) return { reader_score: null, reader_below: null }
  return { reader_score: test.score ?? null, reader_below: test.below_threshold ?? null }
}

function cell(column: Column, value: unknown): string {
  if (value === null || value === undefined) return ''
  if (RATE_COLUMNS.has(column) && typeof value === 'number') return value.toFixed(1)
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (column === 'hook') return String(value).replace(/[\t\r\n]+/g, ' ')
  return String(value)
}

/** The rows as a tab-separated table under the English column headers. */
export function tsv(rows: Row[]): string {
  return [COLUMNS.join('\t'), ...rows.map((row) => COLUMNS.map((column) => cell(column, row[column])).join('\t'))].join('\n')
}
