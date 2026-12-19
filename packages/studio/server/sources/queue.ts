import { join } from 'node:path'
import type { CalendarData, CalendarPost } from '../../shared/calendar'
import { readText } from '../fs'

export interface QueueConfig {
  /** Folder holding the queue's `manifest.json` and, optionally, `published.json`. */
  dir: string
}

/**
 * The versions of the queue contract (contracts/queue/ at the repository root)
 * Studio reads. A new optional field does not change them.
 */
export const MANIFEST_VERSION = 1
export const PUBLISHED_VERSION = 1

type Outcome = NonNullable<CalendarPost['published']>

/**
 * Read the publishing queue of one account and place each item on its day.
 */
export async function readQueueCalendar(config: QueueConfig): Promise<CalendarData> {
  const manifestPath = join(config.dir, 'manifest.json')
  const manifestText = await readText(manifestPath)
  if (manifestText === undefined) throw new Error(`queue manifest not found: ${manifestPath}`)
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
  const outcomes = await readOutcomes(join(config.dir, 'published.json'))
  const posts: CalendarPost[] = []
  for (const [index, entry] of manifest.items.entries()) {
    const item = parseItem(entry)
    if (typeof item === 'string') {
      const rawId = (entry as { id?: unknown } | null)?.id
      const id = typeof rawId === 'string' && rawId !== '' ? rawId : `#${index}`
      console.warn(`Skipping queue item ${id}: ${item}`)
      continue
    }
    const post: CalendarPost = {
      id: `queue#${item.id}`,
      cf: item.cf ?? '',
      name: item.name,
      kind: item.kind === 'reel' ? 'reel' : item.files.length === 1 ? 'image' : 'carousel',
      date: item.date,
      time: item.time,
      state: 'queued',
      dateSource: 'queue',
      queueItem: item.id,
    }
    const outcome = outcomes.get(item.id)
    if (outcome) {
      post.state = 'published'
      post.published = outcome
    }
    posts.push(post)
  }
  return { posts }
}

interface QueueItem {
  id: string
  kind: 'reel' | 'post'
  name: string
  cf: string | null
  files: string[]
  /** The day and the local time of `at`, in the offset `at` is written with. */
  date: string
  time: string
}

/** `at`: an ISO 8601 moment with its offset, e.g. `2026-12-21T12:30:00+01:00`. */
const AT_PATTERN = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

/**
 * Check one manifest item. Returns the reason when it is not valid.
 *
 * The day and time come from `at` only, never from `id` or `name`: an item
 * moved to another day keeps the id and name it was queued with. The queue
 * has two kinds: `reel`, and `post`, which goes out as a carousel with 2 to
 * 10 files and as a single image with one.
 */
function parseItem(entry: unknown): QueueItem | string {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return 'not an object'
  const { id, kind, at, name, cf, files } = entry as Record<string, unknown>
  if (typeof id !== 'string' || id === '') return 'id is missing'
  if (kind !== 'reel' && kind !== 'post') return `kind ${JSON.stringify(kind)} is not reel or post`
  if (typeof name !== 'string') return 'name is not a string'
  if (cf !== null && typeof cf !== 'string') return 'cf is not a string or null'
  if (!Array.isArray(files) || files.length === 0 || files.some((file) => typeof file !== 'string')) {
    return 'files is not a non-empty list of URLs'
  }
  const moment = typeof at === 'string' ? AT_PATTERN.exec(at) : null
  if (!moment || Number.isNaN(Date.parse(at as string))) return `at ${JSON.stringify(at)} is not an ISO 8601 moment with an offset`
  return { id, kind, name, cf, files, date: moment[1], time: moment[2] }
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
