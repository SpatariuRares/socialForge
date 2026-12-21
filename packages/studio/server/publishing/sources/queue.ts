import { publicUrlProblem } from '../../../shared/setup'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import {
  FAILURE_REASONS,
  POSTPONE_REASONS,
  type CalendarData,
  type CalendarPost,
  type CalendarProblem,
  type FailureReason,
  type LastRound,
  type PostponeReason,
} from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { isMissing, readText } from '../../fs'
import { queueFormat } from '../scheduling/checks'
import { r2Client } from '../scheduling/r2Client'
import type { R2Config, R2StoreOptions } from '../scheduling/r2Store'
import type { QueueItemRecord } from '../scheduling/store'
import { optionsProblem, type PublishingOptions } from '../../../shared/publishingOptions'
import { queueCalendarId } from '../../../shared/postIdentity'

export interface QueueConfig {
  /** Folder holding the queue's `manifest.json`, optionally `published.json` and the round reports in `reports/`. */
  dir: string
}

export interface QueueReadOptions {
  /** The current moment, which bounds the round reports read. Defaults to the clock. */
  now?: () => Date
}

/**
 * The versions of the queue contract (contracts/queue/ at the repository root)
 * Studio reads. A new optional field does not change them.
 */
export const MANIFEST_VERSION = 1
export const PUBLISHED_VERSION = 1
export const REPORT_VERSION = 1
export const CONTAINERS_VERSION = 1

/** The round reports read: those of the last `REPORT_HOURS` hours, at most the `MAX_REPORTS` most recent. */
export const REPORT_HOURS = 48
export const MAX_REPORTS = 50

type Outcome = NonNullable<CalendarPost['published']>

/**
 * Where the queue files are: a local folder or the private R2 bucket. The
 * names are the contract's (`manifest.json`, `published.json`,
 * `reports/<at>.json`).
 */
interface QueueBackend {
  /** The file as problems and warnings name it. */
  where(name: string): string
  /** The text of a file, undefined when it does not exist. */
  read(name: string): Promise<string | undefined>
  /** The names of the round reports, `reports/<at>.json`, that sort after `startAfter`, in order. */
  listReports(startAfter: string): Promise<string[]>
  /** False when a missing manifest is an empty queue (a bucket nobody scheduled into yet). */
}

/**
 * Read the publishing queue of one account from a local folder and place
 * each item on its day. Throws on a manifest it cannot read.
 */
export function readQueueCalendar(config: QueueConfig, options: QueueReadOptions = {}): Promise<CalendarData> {
  return readQueue(localBackend(config.dir), options)
}

/**
 * The publishing queue in the private R2 bucket, as a calendar source. It
 * never throws: an R2 error, or a manifest it cannot read, is a problem of
 * the calendar, and its message names neither credential.
 */
export function r2QueueSource(config: R2Config, options: R2StoreOptions & QueueReadOptions = {}): CalendarSource {
  const backend = r2Backend(config, options)
  return async () => {
    try {
      return await readQueue(backend, options)
    } catch (error) {
      const path = error instanceof QueueFileError ? error.path : backend.where('manifest.json')
      return { posts: [], problems: [{ source: 'queue', path, message: (error as Error).message }] }
    }
  }
}

/** A queue file that could not be read, and which one. */
class QueueFileError extends Error {
  constructor(
    readonly path: string,
    message: string,
  ) {
    super(message)
    this.name = 'QueueFileError'
  }
}

function localBackend(dir: string): QueueBackend {
  return {
    where: (name) => join(dir, name),
    async read(name) {
      const text = await readText(join(dir, name))
      if (text === undefined && name === 'manifest.json') await queueFolder(dir)
      return text
    },
    listReports: (startAfter) => localReportNames(dir, startAfter),
  }
}

/**
 * The round reports of a local folder, `reports/<file>`, that sort after
 * `startAfter` (a `reports/<at>` key), in time order. Windows forbids ':' in
 * a file name, so there a report is named with '_' in its place
 * (`2027-03-05T17_30_00.000Z.json`): it is ordered by the key it stands for.
 */
export async function localReportNames(dir: string, startAfter: string): Promise<string[]> {
  let names: string[]
  try {
    names = await readdir(join(dir, 'reports'))
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
  const key = (name: string) => `reports/${name.replaceAll('_', ':')}`
  return names
    .filter((name) => name.endsWith('.json') && key(name) > startAfter)
    .sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0))
    .map((name) => `reports/${name}`)
}

/** Throws when the queue folder itself is missing: a folder with no manifest yet is an empty queue. */
async function queueFolder(dir: string): Promise<void> {
  const found = await stat(dir).catch((error) => {
    if (isMissing(error)) throw new Error(`queue folder not found: ${dir}`)
    throw error
  })
  if (!found.isDirectory()) throw new Error(`queue folder is not a folder: ${dir}`)
}

function r2Backend(config: R2Config, options: R2StoreOptions): QueueBackend {
  const r2 = r2Client(config, options)
  const where = (name: string) => `${config.privateBucket}/${name}`
  return {
    where,
    async read(name) {
      try {
        return (await r2.get('private', name))?.text
      } catch (error) {
        throw new QueueFileError(where(name), (error as Error).message)
      }
    },
    async listReports(startAfter) {
      return (await r2.list('private', 'reports/', startAfter)).filter((name) => name.endsWith('.json'))
    },
  }
}

async function readQueue(backend: QueueBackend, options: QueueReadOptions): Promise<CalendarData> {
  const manifestPath = backend.where('manifest.json')
  const manifestText = await backend.read('manifest.json')
  if (manifestText === undefined) {
    return { posts: [] }
  }
  let manifest: { version?: unknown; items?: unknown }
  try {
    manifest = JSON.parse(manifestText)
  } catch {
    throw new Error(`queue manifest.json is not valid JSON: ${manifestPath}`)
  }
  if (typeof manifest !== 'object' || manifest === null || manifest.version !== MANIFEST_VERSION) {
    throw new Error(
      `queue manifest.json: version ${JSON.stringify(manifest?.version ?? null)} is not supported, Studio reads version ${MANIFEST_VERSION}`,
    )
  }
  if (!Array.isArray(manifest.items)) throw new Error(`queue manifest.json: items is not a list: ${manifestPath}`)
  const publishedText = await backend.read('published.json')
  const outcomes = publishedText === undefined ? new Map<string, Outcome>() : outcomesFromText(publishedText, backend.where('published.json'))
  const problems: CalendarProblem[] = []
  const rounds = await latestRounds(backend, (options.now ?? (() => new Date()))(), problems)
  const posts: CalendarPost[] = []
  for (const [index, entry] of manifest.items.entries()) {
    const item = parseItem(entry)
    if (typeof item === 'string') {
      const rawId = (entry as { id?: unknown } | null)?.id
      const id = typeof rawId === 'string' && rawId !== '' ? rawId : `at index ${index}`
      console.warn(`Skipping queue item ${id}: ${item}`)
      continue
    }
    const post: CalendarPost = {
      id: queueCalendarId(item.id),
      cf: item.cf ?? '',
      name: item.name,
      kind: queueFormat(item.kind, item.files.length),
      date: item.date,
      time: item.time,
      state: 'queued',
      dateSource: 'queue',
      queueItem: item.id,
      ...(item.options && { options: item.options }),
    }
    const outcome = outcomes.get(item.id)
    if (!outcome && item.files.some((file) => publicUrlProblem(file))) post.unreachableMedia = true
    if (outcome) {
      post.state = 'published'
      post.published = outcome
    } else {
      const round = rounds.get(item.id)
      if (round) post.lastRound = round
    }
    posts.push(post)
  }
  return problems.length > 0 ? { posts, problems } : { posts }
}

/**
 * For each item the recent round reports mention, what the latest of them
 * did with it: postponed or failed, or `null` when it published it or found
 * it already published. A report that cannot be read is a problem; the
 * others still count.
 */
async function latestRounds(backend: QueueBackend, now: Date, problems: CalendarProblem[]): Promise<Map<string, LastRound>> {
  const since = `reports/${new Date(now.getTime() - REPORT_HOURS * 3600_000).toISOString()}`
  let names: string[]
  try {
    names = (await backend.listReports(since)).slice(-MAX_REPORTS)
  } catch (error) {
    problems.push({ source: 'queue', path: backend.where('reports/'), message: (error as Error).message })
    return new Map()
  }
  const decided = new Map<string, LastRound | null>()
  for (const name of [...names].reverse()) {
    let report: Report
    try {
      const text = await backend.read(name)
      if (text === undefined) continue
      report = parseReport(text, name)
    } catch (error) {
      const path = error instanceof QueueFileError ? error.path : backend.where(name)
      problems.push({ source: 'queue', path, message: (error as Error).message })
      continue
    }
    for (const id of report.done) if (!decided.has(id)) decided.set(id, null)
    for (const { id, round } of report.rounds) if (!decided.has(id)) decided.set(id, round)
  }
  const rounds = new Map<string, LastRound>()
  for (const [id, round] of decided) if (round) rounds.set(id, round)
  return rounds
}

interface Report {
  /** The items published or found already published in the round. */
  done: string[]
  rounds: { id: string; round: LastRound }[]
}

/** A round report, `reports/<at>.json`. Throws, with the reason, on one it cannot read; skips entries it cannot. */
function parseReport(text: string, name: string): Report {
  let record: Record<string, unknown>
  try {
    record = JSON.parse(text)
  } catch {
    throw new Error('round report: not valid JSON')
  }
  if (typeof record !== 'object' || record === null || Array.isArray(record)) throw new Error('round report: not a JSON object')
  if (record.version !== REPORT_VERSION) {
    throw new Error(`round report: version ${JSON.stringify(record.version ?? null)} is not supported, Studio reads version ${REPORT_VERSION}`)
  }
  const at = typeof record.at === 'string' && record.at !== '' ? record.at : name.replace(/^reports\//, '').replace(/\.json$/, '')
  const entries = (field: string) =>
    (Array.isArray(record[field]) ? record[field] : []).filter(
      (entry): entry is Record<string, unknown> =>
        typeof entry === 'object' && entry !== null && typeof (entry as { id?: unknown }).id === 'string' && (entry as { id: string }).id !== '',
    )
  const rounds: Report['rounds'] = []
  for (const entry of entries('postponed')) {
    if (POSTPONE_REASONS.includes(entry.reason as PostponeReason)) {
      rounds.push({ id: entry.id as string, round: { status: 'postponed', reason: entry.reason as PostponeReason, at } })
    }
  }
  for (const entry of entries('failed')) {
    if (typeof entry.error !== 'string' || entry.error === '') continue
    // A reason Studio does not know is ignored: the failure still shows, with its error.
    const reason = FAILURE_REASONS.includes(entry.reason as FailureReason) ? { reason: entry.reason as FailureReason } : {}
    rounds.push({ id: entry.id as string, round: { status: 'failed', error: entry.error, ...reason, at } })
  }
  return { done: [...entries('published'), ...entries('already')].map((entry) => entry.id as string), rounds }
}

/** A manifest item as Studio reads it, with the day and the local time of `at`, in the offset `at` is written with. */
export interface ParsedQueueItem extends QueueItemRecord {
  date: string
  time: string
}

/** `at`: an ISO 8601 moment with its offset, e.g. `2026-12-21T12:30:00+01:00`. */
const AT_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

/**
 * Check one manifest item, the one typed parse of a stored entry. Returns
 * the reason when it is not valid.
 *
 * The day and time come from `at` only, never from `id` or `name`: an item
 * moved to another day keeps the id and name it was queued with. The queue
 * has two kinds: `reel`, and `post`, which goes out as a carousel with 2 to
 * 10 files and as a single image with one. `caption` and `keys` do not make
 * an item invalid for Studio: a missing caption reads as `''`, and only the
 * string entries of `keys` are kept. Invalid `options` make it invalid, as for
 * the publisher: it would skip it.
 */
export function parseItem(entry: unknown): ParsedQueueItem | string {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return 'not an object'
  const { id, kind, at, name, cf, files, caption, keys, options } = entry as Record<string, unknown>
  if (typeof id !== 'string' || id === '') return 'id is missing'
  if (kind !== 'reel' && kind !== 'post') return `kind ${JSON.stringify(kind)} is not reel or post`
  if (typeof name !== 'string') return 'name is not a string'
  if (cf !== null && typeof cf !== 'string') return 'cf is not a string or null'
  if (!Array.isArray(files) || files.length === 0 || files.some((file) => typeof file !== 'string')) {
    return 'files is not a non-empty list of URLs'
  }
  const moment = typeof at === 'string' ? AT_PATTERN.exec(at) : null
  if (!moment || Number.isNaN(Date.parse(at as string))) return `at ${JSON.stringify(at)} is not an ISO 8601 moment with an offset`
  const problem = optionsProblem(options, kind, files.length)
  if (problem) return problem
  return {
    id,
    kind,
    at: at as string,
    name,
    cf,
    caption: typeof caption === 'string' ? caption : '',
    files,
    keys: Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [],
    ...(options !== undefined && { options: options as PublishingOptions }),
    date: moment[1],
    time: moment[2],
  }
}

/**
 * The publication outcomes, `{ "version": 1, "items": { "<item id>": { "media", "permalink"? } } }`,
 * or the legacy form without a version, `{ "<item id>": { "media", "permalink"? } }`.
 * A file that cannot be read, or has another version, counts as no outcome,
 * with a warning: the items stay queued. An entry without a media id is ignored.
 */
export async function readOutcomes(path: string): Promise<Map<string, Outcome>> {
  const text = await readText(path)
  return text === undefined ? new Map() : outcomesFromText(text, path)
}

/** The outcomes of a `published.json` already read; `path` names it in the warnings. */
export function outcomesFromText(text: string, path: string): Map<string, Outcome> {
  const outcomes = new Map<string, Outcome>()
  let record: { version?: unknown; items?: unknown } | undefined
  try {
    record = JSON.parse(text)
  } catch {
    record = undefined
  }
  if (typeof record !== 'object' || record === null || Array.isArray(record)) {
    console.warn(`Ignoring queue published.json: not a JSON object (${path})`)
    return outcomes
  }
  const legacy = !('version' in record)
  if (!legacy && record.version !== PUBLISHED_VERSION) {
    console.warn(
      `Ignoring queue published.json: version ${JSON.stringify(record.version)} is not supported, Studio reads version ${PUBLISHED_VERSION} (${path})`,
    )
    return outcomes
  }
  const items = legacy ? record : record.items
  if (typeof items !== 'object' || items === null || Array.isArray(items)) {
    console.warn(`Ignoring queue published.json: items is not an object (${path})`)
    return outcomes
  }
  for (const [id, entry] of Object.entries(items)) {
    const { media, permalink } = (entry ?? {}) as Record<string, unknown>
    if (typeof media !== 'string' || media === '') continue
    outcomes.set(id, typeof permalink === 'string' && permalink !== '' ? { media, permalink } : { media })
  }
  return outcomes
}

/**
 * The moment of the first of the round reports `names` (sorted, read in
 * order with `read`) that lists `id` among its `published` items. A report
 * that cannot be read is skipped.
 */
export async function firstPublishedRound(names: string[], read: (name: string) => Promise<string | undefined>, id: string): Promise<string | undefined> {
  for (const name of names) {
    let record: { version?: unknown; at?: unknown; published?: unknown }
    try {
      record = JSON.parse((await read(name)) ?? 'null')
    } catch {
      continue
    }
    if (typeof record !== 'object' || record === null || record.version !== REPORT_VERSION || !Array.isArray(record.published)) continue
    if (!record.published.some((entry) => (entry as { id?: unknown } | null)?.id === id)) continue
    return typeof record.at === 'string' && record.at !== '' ? record.at : name.replace(/^reports\//, '').replace(/\.json$/, '')
  }
  return undefined
}

/** containers.json could not be read: Studio cannot tell which items the publisher is processing. */
export class ContainersUnreadableError extends Error {
  constructor(readonly reason: string) {
    super(`containers.json cannot be read (${reason})`)
    this.name = 'ContainersUnreadableError'
  }
}

/**
 * The ids of the items `containers.json` lists, `{ "version": 1, "items": { "<item id>": { "container", "created" } } }`:
 * the reels the publisher is processing. Throws `ContainersUnreadableError` on a file it cannot read.
 */
export function containerIdsFromText(text: string): Set<string> {
  let record: { version?: unknown; items?: unknown }
  try {
    record = JSON.parse(text)
  } catch {
    throw new ContainersUnreadableError('not valid JSON')
  }
  if (typeof record !== 'object' || record === null || Array.isArray(record)) throw new ContainersUnreadableError('not a JSON object')
  if (record.version !== CONTAINERS_VERSION) {
    throw new ContainersUnreadableError(`version ${JSON.stringify(record.version ?? null)} is not supported, Studio reads version ${CONTAINERS_VERSION}`)
  }
  if (typeof record.items !== 'object' || record.items === null || Array.isArray(record.items)) throw new ContainersUnreadableError('items is not an object')
  return new Set(Object.keys(record.items))
}
