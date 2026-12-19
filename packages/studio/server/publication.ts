import { FORMATS, type Format } from '../shared/calendar'

/**
 * `publication.json`, the local record of a published post, as fixed by the
 * ReelForge contract (`contract/publication.schema.json`).
 */
export interface Publication {
  url: string
  /** The day the post went out, `YYYY-MM-DD`. */
  date: string
  account: string
  formats: Format[]
  reader_test?: Record<string, unknown>
}

export type PublicationResult =
  | { ok: true; publication: Publication }
  | { ok: false; field: string; reason: string }

const URL_PATTERN = /^https:\/\/www\.instagram\.com\/(p|reel|tv)\/[A-Za-z0-9_-]+\/$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const ACCOUNT_PATTERN = /^[A-Za-z0-9._]{1,30}$/
const KNOWN_FIELDS = new Set(['url', 'date', 'account', 'formats', 'reader_test'])

/** Check a parsed `publication.json` against the contract rules. */
export function parsePublication(value: unknown): PublicationResult {
  if (!isObject(value)) return refuse('', 'not an object')

  for (const field of Object.keys(value)) {
    if (!KNOWN_FIELDS.has(field)) return refuse(field, 'unknown field')
  }

  const { url, date, account, formats, reader_test } = value
  if (typeof url !== 'string' || !URL_PATTERN.test(url)) return refuse('url', 'not an Instagram permalink')
  if (typeof date !== 'string' || !DATE_PATTERN.test(date)) return refuse('date', 'not a YYYY-MM-DD date')
  if (!isRealDay(date)) return refuse('date', 'not a real day')
  if (typeof account !== 'string' || !ACCOUNT_PATTERN.test(account)) {
    return refuse('account', 'not an Instagram account')
  }
  if (!Array.isArray(formats) || formats.length === 0) return refuse('formats', 'not a non-empty list')
  if (!formats.every((format) => (FORMATS as readonly unknown[]).includes(format))) {
    return refuse('formats', 'unknown format')
  }
  if (new Set(formats).size !== formats.length) return refuse('formats', 'repeated format')
  if (reader_test !== undefined && !isObject(reader_test)) return refuse('reader_test', 'not an object')

  return { ok: true, publication: value as unknown as Publication }
}

function isRealDay(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function refuse(field: string, reason: string): PublicationResult {
  return { ok: false, field, reason }
}
