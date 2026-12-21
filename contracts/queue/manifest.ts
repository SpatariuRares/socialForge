// Reads manifest.json as schema/manifest.schema.json describes it: the one
// parser and the one item validation of the queue contract. Studio and the
// publisher both read the manifest through it, so an item one of them skips
// the other skips too.
//
// Plain TypeScript with no imports outside this folder: each package imports
// it by relative source path, so neither depends on the other at install time.
import { characters, optionsProblem, type PublishingOptions } from './options'

export type Kind = 'reel' | 'post'

/** One queued item, as Studio wrote it. */
export interface QueueItem {
  id: string
  kind: Kind
  /** ISO 8601 moment with its offset. */
  at: string
  name: string
  cf: string | null
  caption: string
  files: string[]
  keys: string[]
  /** The publishing options; absent on items queued before them. */
  options?: PublishingOptions
}

/** The manifest version this contract describes. A reader refuses any other. */
export const MANIFEST_VERSION = 1

/** `at`: an ISO 8601 moment with its offset, e.g. `2027-01-12T12:30:00+01:00`. */
export const AT = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/** Why a whole manifest is refused. Readers switch on it and word the error themselves. */
export type ManifestRefusal = 'not-json' | 'not-an-object' | 'no-version' | 'unknown-version' | 'items-not-a-list'

export type ManifestEntries =
  | { ok: true; entries: unknown[] }
  | { ok: false; reason: ManifestRefusal; version?: unknown }

/** An entry of the manifest that is not a valid item, with what can still be read of it. */
export interface SkippedItem {
  /** Its position in `items`, from 0. */
  index: number
  /** Its id, when it is a non-empty string. */
  id?: string
  /** Its `at`, when it is a moment with its offset. */
  at?: string
  /** Why it is skipped. */
  problem: string
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStringList = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) &&
  value.length >= 1 &&
  value.length <= max &&
  value.every((entry) => typeof entry === 'string' && entry.length > 0)

/** Whether `at` is an ISO 8601 moment with its offset. */
export const isMoment = (at: unknown): at is string => typeof at === 'string' && AT.test(at) && !Number.isNaN(Date.parse(at))

/** Why `entry` is not a valid item, or null when it is one. */
export function itemProblem(entry: unknown): string | null {
  if (!isObject(entry)) return 'not an object'
  const { id, kind, at, name, cf, caption, files, keys, options } = entry
  if (typeof id !== 'string' || id === '') return 'no id'
  if (kind !== 'reel' && kind !== 'post') return 'unknown kind'
  if (!isMoment(at)) return '`at` is not a moment with its offset'
  if (typeof name !== 'string') return 'name is not a string'
  if (cf !== null && typeof cf !== 'string') return 'cf is neither a string nor null'
  if (typeof caption !== 'string' || caption === '' || characters(caption) > 2200)
    return 'caption is empty or longer than 2,200 characters'
  const max = kind === 'reel' ? 1 : 10
  if (!isStringList(files, max)) return `files is not a list of 1 to ${max} URLs`
  if (!isStringList(keys, max)) return `keys is not a list of 1 to ${max} keys`
  return optionsProblem(options, kind, files.length)
}

/**
 * The entries of the text of manifest.json, valid items or not. Not JSON, not
 * an object, no supported version or no item list refuses the whole manifest.
 */
export function readManifestEntries(text: string): ManifestEntries {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not-json' }
  }
  if (!isObject(data)) return { ok: false, reason: 'not-an-object' }
  if (data.version === undefined) return { ok: false, reason: 'no-version' }
  if (data.version !== MANIFEST_VERSION) return { ok: false, reason: 'unknown-version', version: data.version }
  if (!Array.isArray(data.items)) return { ok: false, reason: 'items-not-a-list' }
  return { ok: true, entries: data.items }
}

/** The valid items of the manifest's entries, in order, and the entries skipped, with why. */
export function readItems(entries: unknown[]): { items: QueueItem[]; skipped: SkippedItem[] } {
  const items: QueueItem[] = []
  const skipped: SkippedItem[] = []
  entries.forEach((entry, index) => {
    const problem = itemProblem(entry)
    if (problem === null) {
      items.push(entry as QueueItem)
      return
    }
    const { id, at } = isObject(entry) ? entry : {}
    skipped.push({ index, ...(typeof id === 'string' && id !== '' && { id }), ...(isMoment(at) && { at }), problem })
  })
  return { items, skipped }
}

/** The day and the time of day of a moment, `YYYY-MM-DD` and `HH:MM`, in the offset it is written with. */
export function dayAndTime(at: string): { date: string; time: string } {
  const moment = AT.exec(at)
  if (!moment) throw new Error(`${JSON.stringify(at)} is not a moment with its offset`)
  return { date: moment[1]!, time: moment[2]! }
}
