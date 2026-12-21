/**
 * The inbound `insights.json` contract (contracts/insights): where the files
 * are, and reading one into entries the report can trust.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ReportError } from './errors.ts'

export const FILE = 'insights.json'

export interface Reading {
  at?: unknown
  age_days?: unknown
  metrics: Record<string, unknown>
}

export interface Entry {
  published?: unknown
  hook?: string
  readings: Record<string, Reading>
}

/** A positive integer day written in ASCII digits, such as "2", "7" or "28". */
export function isPositiveDay(raw: unknown): raw is string {
  return typeof raw === 'string' && /^[0-9]+$/.test(raw) && Number(raw) > 0
}

/** Every `insights.json` of `content`: in stateless post folders and in the post folders of each state, once each, sorted. */
export function insightsFiles(content: string, states: string[]): string[] {
  const seen = new Map<string, string>()
  const scan = (folder: string) => {
    for (const name of subfolders(folder)) {
      const file = join(folder, name, FILE)
      if (existsSync(file) && statSync(file).isFile() && !seen.has(realpathSync(file))) seen.set(realpathSync(file), file)
    }
  }
  scan(content)
  for (const state of states) scan(join(content, state))
  return [...seen.values()].sort()
}

function subfolders(folder: string): string[] {
  try {
    return readdirSync(folder, { withFileTypes: true }).filter((item) => item.isDirectory() && !item.name.startsWith('.')).map((item) => item.name)
  } catch {
    return []
  }
}

/** Reads `path` and checks its structure and the day keys of every reading; stops with a one-line `ReportError` naming the file. */
export function loadInsights(path: string): Record<string, Entry> {
  let raw: string
  try {
    raw = readFileSync(path, 'utf8')
  } catch (error) {
    throw new ReportError(`${path}: cannot be read (${(error as NodeJS.ErrnoException).code ?? String(error)})`)
  }
  let data: unknown
  try {
    data = JSON.parse(raw)
  } catch (error) {
    throw new ReportError(`${path}: not valid JSON (${oneLine((error as Error).message)})`)
  }
  if (!isObject(data)) throw new ReportError(`${path}: expected a JSON object keyed by published kind`)
  for (const [kind, entry] of Object.entries(data)) {
    if (!isObject(entry)) throw new ReportError(`${path}: «${kind}» must be a JSON object`)
    if (entry.hook !== undefined && typeof entry.hook !== 'string') throw new ReportError(`${path}: «${kind}».hook must be a string`)
    const readings = entry.readings
    if (!isObject(readings)) throw new ReportError(`${path}: «${kind}».readings must be a JSON object`)
    for (const [day, reading] of Object.entries(readings)) {
      if (!isPositiveDay(day)) throw new ReportError(`${path}: «${kind}».readings key «${day}» must be a positive integer day`)
      if (!isObject(reading)) throw new ReportError(`${path}: «${kind}».readings.${day} must be a JSON object`)
      if (!isObject(reading.metrics)) throw new ReportError(`${path}: «${kind}».readings.${day}.metrics must be a JSON object`)
    }
  }
  return data as Record<string, Entry>
}

/** A moment of `published`: its UTC instant, and the date, weekday and time on its own offset. */
export interface Moment {
  instant: number
  date: string
  weekday: string
  hour: string
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const ISO = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,]\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/

/** Reads `published` of the entry `kind` as ISO 8601 with a required offset. */
export function publishedMoment(path: string, kind: string, published: unknown): Moment {
  if (typeof published !== 'string' || published.trim() === '') {
    throw new ReportError(`${path}: «${kind}».published must be an ISO 8601 datetime string`)
  }
  const match = ISO.exec(published)
  const [, y, mo, d, h = '00', mi = '00', s = '00', offset] = match ?? []
  const local = match ? Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)) : NaN
  const check = new Date(local)
  if (!match || Number.isNaN(local) || check.getUTCDate() !== Number(d) || check.getUTCMonth() !== Number(mo) - 1 || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) {
    throw new ReportError(`${path}: «${kind}».published «${published}» is not valid ISO 8601`)
  }
  if (offset === undefined) throw new ReportError(`${path}: «${kind}».published «${published}» must include a timezone offset`)
  const minutes = offset === 'Z' ? 0 : (offset[0] === '-' ? -1 : 1) * (Number(offset.slice(1, 3)) * 60 + Number(offset.slice(-2)))
  return { instant: local - minutes * 60_000, date: `${y}-${mo}-${d}`, weekday: WEEKDAYS[check.getUTCDay()]!, hour: `${h}:${mi}` }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim()
}
