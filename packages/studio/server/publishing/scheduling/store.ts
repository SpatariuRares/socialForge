/**
 * Where scheduled items go: a queue store holds `manifest.json` (the queue
 * contract, contracts/queue/) and the public files of each item. The local
 * folder store (`localStore.ts`) is for tests and local use; an R2 store
 * implements the same interface.
 *
 * Every write names the revision of the manifest it was computed on. A store
 * refuses a write whose revision is no longer the current one
 * (`QueueConflictError`), so two writers never overwrite each other: R2 does
 * it with an ETag match, the local store by comparing a hash of the file.
 */
import { randomBytes } from 'node:crypto'
import type { PublishingOptions } from '../../../shared/publishingOptions'

/** A manifest item, as the queue contract writes it. */
export interface QueueItemRecord {
  id: string
  kind: 'reel' | 'post'
  /** ISO 8601 moment with its offset. */
  at: string
  name: string
  cf: string | null
  caption: string
  /** Public URLs, in publishing order. */
  files: string[]
  /** The store keys of `files`, same order, `<random>/<file>`. */
  keys: string[]
  /** The publishing options; absent when there are none, as on items queued before them. */
  options?: PublishingOptions
}

/** An item to add: the store gives its `files` and `keys`. */
export type NewQueueItem = Omit<QueueItemRecord, 'files' | 'keys'>

/** An item to add and the local files it publishes. */
export interface NewQueueEntry {
  item: NewQueueItem
  files: QueueFile[]
}

/** A local file to publish, and the file name it is published under. */
export interface QueueFile {
  path: string
  name: string
}

/** The revision of the manifest: an opaque tag, `null` when there is no manifest yet. */
export type Revision = string | null

export interface ManifestSnapshot {
  /** The manifest items as stored, valid or not: a write keeps the ones it does not touch as they are. */
  items: unknown[]
  revision: Revision
}

export interface QueueStore {
  /** The manifest and its revision. Throws on a manifest it cannot read or of an unknown version. */
  readManifest(): Promise<ManifestSnapshot>
  /** Why the media this store uploads cannot reach Instagram, undefined when they can: nothing is queued while it is set. */
  readonly mediaProblem?: string
  /** The outcomes `published.json` records, by item id. */
  readOutcomes(): Promise<Map<string, Outcome>>
  /**
   * The ids of the items `containers.json` lists: reels the publisher is
   * processing. Empty without the file; throws `ContainersUnreadableError` on
   * one it cannot read.
   */
  readContainers(): Promise<Set<string>>
  /**
   * The moment of the first round report after `since` (an ISO 8601 moment)
   * that published the item, undefined when no report kept says so.
   */
  publishedRound(id: string, since: string): Promise<string | undefined>
  /**
   * Upload the files under a new random key segment, then add the item to the
   * manifest, if it is still at `expected`. When the manifest write fails the
   * uploaded files are removed.
   */
  addItem(item: NewQueueItem, files: QueueFile[], expected: Revision): Promise<{ item: QueueItemRecord; revision: Revision }>
  /**
   * Upload the files of several items, each under its own new random key
   * segment, then add them all to the manifest in one write, if it is still
   * at `expected`. When an upload or the write fails, nothing is added and
   * every uploaded file is removed.
   */
  addItems(entries: NewQueueEntry[], expected: Revision): Promise<{ items: QueueItemRecord[]; revision: Revision }>
  /** Remove an item from the manifest, if it is still at `expected`, then its files. */
  removeItem(id: string, expected: Revision): Promise<{ item: QueueItemRecord; revision: Revision }>
  /** Remove several items from the manifest in one write, if it is still at `expected`, then their files. */
  removeItems(ids: string[], expected: Revision): Promise<{ items: QueueItemRecord[]; revision: Revision }>
  /**
   * Give an item a new `at` in one manifest write, if it is still at
   * `expected`; the item keeps its id and its place in the manifest. Without
   * `files` it keeps its uploaded files; with them, they are uploaded under a
   * new random key segment first, and the old files are removed only after
   * the write (the new ones when the write fails).
   */
  moveItem(id: string, at: string, files: QueueFile[] | undefined, expected: Revision): Promise<{ item: QueueItemRecord; revision: Revision }>
  /** Whether the stored files of these keys hold, in order, the same names and bytes as these local files. */
  sameFiles(keys: string[], files: QueueFile[]): Promise<boolean>
}

/** An outcome of `published.json`: the media id and, when the publisher had it, the permalink. */
export interface Outcome {
  media: string
  permalink?: string
}

/** The round reports `publishedRound` reads at most. */
export const MAX_ROUNDS_READ = 100

/** The manifest changed since it was read: read it again and retry, or refuse. */
export class QueueConflictError extends Error {
  constructor() {
    super('The queue changed since it was read')
    this.name = 'QueueConflictError'
  }
}

/** The queue has no item with this id. */
export class QueueItemNotFoundError extends Error {
  constructor(id: string) {
    super(`No queued item ${id}`)
    this.name = 'QueueItemNotFoundError'
  }
}

/** A key a store writes: one random segment, one file name. Anything else is never deleted. */
export const QUEUE_KEY = /^[0-9a-f]{32}\/[A-Za-z0-9][A-Za-z0-9._-]*$/

/** The keys of a new item's files, under one new random segment. Throws on a file name that is not one plain name. */
export function newItemKeys(files: QueueFile[]): string[] {
  const segment = randomBytes(16).toString('hex')
  const keys = files.map((file) => `${segment}/${file.name}`)
  if (keys.some((key) => !QUEUE_KEY.test(key))) throw new Error('A queue file name must be one plain file name')
  return keys
}

/** The manifest entry with this id, as stored (valid or not), undefined when there is none. */
export function findItem(snapshot: Pick<ManifestSnapshot, 'items'>, id: string): unknown {
  return snapshot.items.find((entry) => (entry as { id?: unknown } | null)?.id === id)
}

/** What `removeItems` needs from a store: its manifest read and conditional write, and its file removal. */
export interface ManifestAccess {
  read(): Promise<ManifestSnapshot>
  write(items: unknown[], expected: Revision): Promise<Revision>
  /** Remove these keys' files, never one that does not match `QUEUE_KEY`. */
  removeFiles(keys: string[]): Promise<void>
}

/**
 * Remove several items from the manifest in one write, if it is still at
 * `expected`, then their files: the body of every store's `removeItems`.
 */
export async function removeItems(
  access: ManifestAccess,
  ids: string[],
  expected: Revision,
): Promise<{ items: QueueItemRecord[]; revision: Revision }> {
  const snapshot = await access.read()
  if (snapshot.revision !== expected) throw new QueueConflictError()
  const removed = ids.map((id) => {
    const entry = findItem(snapshot, id)
    if (entry === undefined) throw new QueueItemNotFoundError(id)
    return entry as QueueItemRecord
  })
  const next = await access.write(
    snapshot.items.filter((entry) => !removed.includes(entry as QueueItemRecord)),
    expected,
  )
  const keys = removed.flatMap((record) => (Array.isArray(record.keys) ? record.keys.filter((key) => typeof key === 'string') : []))
  await access.removeFiles(keys.filter((key) => QUEUE_KEY.test(key)))
  return { items: removed, revision: next }
}

/** What `moveItem` needs from a store: `ManifestAccess`, and the upload of new files. */
export interface MoveAccess extends ManifestAccess {
  /** Upload files under one new random key segment: their keys and public URLs. Removes what it uploaded when it fails. */
  upload(files: QueueFile[]): Promise<{ files: string[]; keys: string[] }>
}

/** The body of every store's `moveItem`: one conditional manifest write, the item replaced in place. */
export async function moveItem(
  access: MoveAccess,
  id: string,
  at: string,
  files: QueueFile[] | undefined,
  expected: Revision,
): Promise<{ item: QueueItemRecord; revision: Revision }> {
  const snapshot = await access.read()
  if (snapshot.revision !== expected) throw new QueueConflictError()
  const index = snapshot.items.findIndex((entry) => (entry as { id?: unknown } | null)?.id === id)
  if (index === -1) throw new QueueItemNotFoundError(id)
  const old = snapshot.items[index] as QueueItemRecord
  const uploaded = files ? await access.upload(files) : undefined
  const record: QueueItemRecord = { ...old, at, ...uploaded }
  let revision: Revision
  try {
    revision = await access.write(
      snapshot.items.map((entry, position) => (position === index ? record : entry)),
      expected,
    )
  } catch (error) {
    if (uploaded) await access.removeFiles(uploaded.keys)
    throw error
  }
  if (uploaded) {
    const kept = new Set(uploaded.keys)
    const oldKeys = Array.isArray(old.keys) ? old.keys.filter((key) => typeof key === 'string' && QUEUE_KEY.test(key) && !kept.has(key)) : []
    await access.removeFiles(oldKeys)
  }
  return { item: record, revision }
}

/** The body of every store's `addItems`: the uploads, then one conditional manifest write. */
export async function addItems(
  access: MoveAccess,
  entries: NewQueueEntry[],
  expected: Revision,
): Promise<{ items: QueueItemRecord[]; revision: Revision }> {
  // Fail fast on stale data, before uploading; the conditional write below is the real guard.
  const snapshot = await access.read()
  if (snapshot.revision !== expected) throw new QueueConflictError()
  const uploaded: string[] = []
  try {
    const records: QueueItemRecord[] = []
    for (const { item, files } of entries) {
      const stored = await access.upload(files)
      uploaded.push(...stored.keys)
      records.push({ ...item, ...stored })
    }
    const revision = await access.write([...snapshot.items, ...records], expected)
    return { items: records, revision }
  } catch (error) {
    await access.removeFiles(uploaded)
    throw error
  }
}

/** The file name a store key ends with. */
export const keyFileName = (key: string) => key.slice(key.indexOf('/') + 1)
