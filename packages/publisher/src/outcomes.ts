// Reads published.json as contracts/queue/schema/published.schema.json describes it.

export type OutcomesRead =
  /** The ids that already have an outcome. */
  | { ok: true; ids: Set<string> }
  /** Unreadable: the round publishes nothing and never overwrites it. */
  | { ok: false; error: string }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const outcomesOf = (map: Record<string, unknown>) =>
  Object.values(map).every((outcome) => isObject(outcome) && typeof outcome.media === 'string')

/** Parse published.json; null (no file yet) means no outcomes. Accepts the legacy form. */
export function parseOutcomes(text: string | null): OutcomesRead {
  if (text === null) return { ok: true, ids: new Set() }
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
    return { ok: true, ids: new Set(Object.keys(data)) }
  }
  if (data.version !== 1)
    return unreadable(`has version ${JSON.stringify(data.version)}, the publisher reads version 1`)
  if (!isObject(data.items) || !outcomesOf(data.items))
    return unreadable('has an outcome without media')
  return { ok: true, ids: new Set(Object.keys(data.items)) }
}
