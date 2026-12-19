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
}

/** An item to add: the store gives its `files` and `keys`. */
export type NewQueueItem = Omit<QueueItemRecord, 'files' | 'keys'>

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
  /** The ids of the items `published.json` records an outcome for. */
  readPublished(): Promise<Set<string>>
  /**
   * Upload the files under a new random key segment, then add the item to the
   * manifest, if it is still at `expected`. When the manifest write fails the
   * uploaded files are removed.
   */
  addItem(item: NewQueueItem, files: QueueFile[], expected: Revision): Promise<{ item: QueueItemRecord; revision: Revision }>
  /** Remove an item from the manifest, if it is still at `expected`, then its files. */
  removeItem(id: string, expected: Revision): Promise<{ item: QueueItemRecord; revision: Revision }>
}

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
