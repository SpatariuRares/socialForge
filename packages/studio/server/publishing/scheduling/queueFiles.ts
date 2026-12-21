/**
 * The queue files the publisher writes, as Studio reads them: the outcomes
 * (`published.json`), the reel containers (`containers.json`) and the round
 * reports (`reports/<at>.json`), as contracts/queue/README.md describes them.
 * The calendar source and both queue stores read them here.
 */
import { readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { isMissing, readText } from '../../fs'
import type { Outcome } from './store'

/**
 * The versions of the queue contract (contracts/queue/ at the repository root)
 * Studio reads. A new optional field does not change them.
 */
export const PUBLISHED_VERSION = 1
export const REPORT_VERSION = 1
export const CONTAINERS_VERSION = 1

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
