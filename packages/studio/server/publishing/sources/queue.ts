import { publicUrlProblem } from '../../../shared/setup'
import { stat } from 'node:fs/promises'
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
import { dayAndTime } from '../../../../../contracts/queue/manifest'
import { queueItems, readManifest } from '../scheduling/manifest'
import { localReportNames, outcomesFromText, REPORT_VERSION } from '../scheduling/queueFiles'
import { r2Client } from '../scheduling/r2Client'
import type { R2Config, R2StoreOptions } from '../scheduling/r2Store'
import { queueCalendarId } from '../../../shared/postIdentity'

export {
  CONTAINERS_VERSION,
  containerIdsFromText,
  ContainersUnreadableError,
  firstPublishedRound,
  localReportNames,
  outcomesFromText,
  PUBLISHED_VERSION,
  readOutcomes,
  REPORT_VERSION,
} from '../scheduling/queueFiles'
export { MANIFEST_VERSION, parseItem, type ParsedQueueItem } from '../scheduling/manifest'

export interface QueueConfig {
  /** Folder holding the queue's `manifest.json`, optionally `published.json` and the round reports in `reports/`. */
  dir: string
}

export interface QueueReadOptions {
  /** The current moment, which bounds the round reports read. Defaults to the clock. */
  now?: () => Date
}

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
  const entries = readManifest(manifestText, manifestPath)
  const publishedText = await backend.read('published.json')
  const outcomes = publishedText === undefined ? new Map<string, Outcome>() : outcomesFromText(publishedText, backend.where('published.json'))
  const problems: CalendarProblem[] = []
  const rounds = await latestRounds(backend, (options.now ?? (() => new Date()))(), problems)
  const posts: CalendarPost[] = []
  const { items, skipped } = queueItems(entries)
  for (const { index, id, at, problem } of skipped) {
    console.warn(`Skipping queue item ${id ?? `at index ${index}`}: ${problem}`)
    // The publisher skips it every round: it needs attention, never shows as Queued.
    problems.push({
      source: 'queue',
      path: manifestPath,
      message: `item ${id ?? `#${index + 1}`} skipped: ${problem}`,
      skippedItem: { ...(id !== undefined && { id }), ...(at !== undefined && { date: dayAndTime(at).date }), problem },
    })
  }
  for (const item of items) {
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

