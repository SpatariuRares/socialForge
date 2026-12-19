// Reads and writes containers.json as contracts/queue/schema/containers.schema.json describes it:
// the reel containers created and not yet published or given up, keyed by item id.

/** A reel container in progress. */
export interface PendingContainer {
  /** The Instagram container id. */
  container: string
  /** When it was created, UTC. */
  created: string
}

export type Pending = Record<string, PendingContainer>

export type ContainersRead =
  | { ok: true; items: Pending }
  /** Unreadable: no reel is published and the file is never overwritten. */
  | { ok: false; error: string }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPending = (value: unknown) =>
  isObject(value) &&
  typeof value.container === 'string' &&
  value.container !== '' &&
  typeof value.created === 'string' &&
  !Number.isNaN(Date.parse(value.created))

/** Parse containers.json; null (no file yet) means no container in progress. */
export function parseContainers(text: string | null): ContainersRead {
  if (text === null) return { ok: true, items: {} }
  const unreadable = (why: string): ContainersRead => ({
    ok: false,
    error: `containers.json ${why}: left as it is, no reel published`,
  })
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return unreadable('is not valid JSON')
  }
  if (!isObject(data)) return unreadable('is not an object')
  if (data.version !== 1)
    return unreadable(`has version ${JSON.stringify(data.version)}, the publisher reads version 1`)
  if (!isObject(data.items) || !Object.values(data.items).every(isPending))
    return unreadable('has a container without an id or a creation time')
  return { ok: true, items: data.items as Pending }
}

/**
 * The text of containers.json with the container of item `id` set, or dropped
 * when `entry` is undefined. Throws on an unreadable file, which is never
 * overwritten.
 */
export function withContainer(text: string | null, id: string, entry: PendingContainer | undefined): string {
  const read = parseContainers(text)
  if (!read.ok) throw new Error(read.error)
  const items = { ...read.items }
  if (entry === undefined) delete items[id]
  else items[id] = entry
  return JSON.stringify({ version: 1, items }, null, 2)
}
