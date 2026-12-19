// Reads and writes published.json as contracts/queue/schema/published.schema.json describes it.
import type { Outcome } from './report'

type Recorded = Record<string, { media: string; permalink?: string }>

export type OutcomesRead =
  /** The ids that already have an outcome, and the outcomes (the legacy form read as version 1). */
  | { ok: true; ids: Set<string>; items: Recorded }
  /** Unreadable: the round publishes nothing and never overwrites it. */
  | { ok: false; error: string }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const outcomesOf = (map: Record<string, unknown>) =>
  Object.values(map).every((outcome) => isObject(outcome) && typeof outcome.media === 'string')

/** Parse published.json; null (no file yet) means no outcomes. Accepts the legacy form. */
export function parseOutcomes(text: string | null): OutcomesRead {
  if (text === null) return { ok: true, ids: new Set(), items: {} }
  const unreadable = (why: string): OutcomesRead => ({
    ok: false,
    error: `published.json ${why}: left as it is, nothing published`,
  })
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return unreadable('is not valid JSON')
  }
  if (!isObject(data)) return unreadable('is not an object')
  if (!('version' in data)) {
    if (!outcomesOf(data)) return unreadable('has an outcome without media')
    return { ok: true, ids: new Set(Object.keys(data)), items: data as Recorded }
  }
  if (data.version !== 1)
    return unreadable(`has version ${JSON.stringify(data.version)}, the publisher reads version 1`)
  if (!isObject(data.items) || !outcomesOf(data.items))
    return unreadable('has an outcome without media')
  return { ok: true, ids: new Set(Object.keys(data.items)), items: data.items as Recorded }
}

/**
 * The text of published.json with `outcome` added. Always written in version
 * 1: a legacy file keeps its outcomes and gains the version. Throws on an
 * unreadable file, which is never overwritten.
 */
export function withOutcome(text: string | null, outcome: Outcome): string {
  const read = parseOutcomes(text)
  if (!read.ok) throw new Error(read.error)
  const { id, ...recorded } = outcome
  return JSON.stringify({ version: 1, items: { ...read.items, [id]: recorded } }, null, 2)
}
