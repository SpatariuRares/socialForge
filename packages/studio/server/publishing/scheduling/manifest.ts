/**
 * Studio's one reading of the queue's `manifest.json`, used by the calendar
 * source, both queue stores and the scheduling checks. The parser and the
 * item validation are the queue contract's (contracts/queue/manifest.ts), the
 * ones the publisher uses: an item the publisher skips, Studio skips too, and
 * says why. This file only words Studio's errors and adds each item's day.
 */
import {
  dayAndTime,
  itemProblem,
  MANIFEST_VERSION,
  readItems,
  readManifestEntries,
  type QueueItem,
  type SkippedItem,
} from '../../../../../contracts/queue/manifest'

export { MANIFEST_VERSION, type SkippedItem }

/** A manifest item as Studio reads it, with the day and the local time of `at`, in the offset `at` is written with. */
export interface ParsedQueueItem extends QueueItem {
  date: string
  time: string
}

/**
 * The entries of the text of `manifest.json`, valid items or not: a write
 * keeps the ones it does not touch as they are. Throws, naming `where`, on a
 * manifest that is not JSON, has no list of items or a version Studio does not
 * read.
 */
export function readManifest(text: string, where: string): unknown[] {
  const read = readManifestEntries(text)
  if (read.ok) return read.entries
  switch (read.reason) {
    case 'not-json':
      throw new Error(`queue manifest.json is not valid JSON: ${where}`)
    case 'items-not-a-list':
      throw new Error(`queue manifest.json: items is not a list: ${where}`)
    default:
      throw new Error(`queue manifest.json: version ${JSON.stringify(read.version ?? null)} is not supported, Studio reads version ${MANIFEST_VERSION}`)
  }
}

/**
 * The valid items of the manifest's entries, with their day, and the entries
 * the publisher skips, with why. The day and time come from `at` only, never
 * from `id` or `name`: an item moved to another day keeps the id and name it
 * was queued with.
 */
export function queueItems(entries: unknown[]): { items: ParsedQueueItem[]; skipped: SkippedItem[] } {
  const { items, skipped } = readItems(entries)
  return { items: items.map(withDay), skipped }
}

/** One manifest entry as a valid item, or the reason the publisher skips it. */
export function parseItem(entry: unknown): ParsedQueueItem | string {
  const problem = itemProblem(entry)
  return problem === null ? withDay(entry as QueueItem) : problem
}

const withDay = (item: QueueItem): ParsedQueueItem => ({ ...item, ...dayAndTime(item.at) })
