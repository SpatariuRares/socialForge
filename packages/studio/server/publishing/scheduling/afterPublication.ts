/**
 * After publication, two actions, each previewed first: record a published
 * item in its post folder (`record.ts`), the only action that changes
 * project files, and clean up the queue, which removes the published items
 * from the manifest and their files from the store.
 *
 * `record` and `cleanup` here are unguarded: the scheduler (`index.ts`) runs
 * them behind its mutex, cleanup on fresh data when the manifest changed.
 */
import type { Publication } from '../publication'
import type { PostDetailsOptions } from '../details'
import { parseItem } from '../sources/queue'
import { queueFormat } from './checks'
import type { SchedulingConfig } from './config'
import { applyRecord, planRecord, type PlanResult } from './record'
import { findItem, type QueueStore } from './store'

export type RecordOutcome =
  | { status: 'planned' | 'recorded'; publication: Publication; changes: string[] }
  | { status: 'refused'; problems: string[] }

/** A published item cleanup would remove: its id, name and store keys, and what to know first. */
export interface CleanupEntry {
  id: string
  name: string
  keys: string[]
  warnings: string[]
}

export type CleanupOutcome = { status: 'cleaned'; items: CleanupEntry[] } | { status: 'refused'; problems: string[] }

export interface AfterPublicationOptions {
  store: QueueStore
  /** Where the post files are: `contentDir` and `states` say where a record goes. */
  files: PostDetailsOptions
  config: SchedulingConfig
}

export interface AfterPublication {
  previewRecord(itemId: string): Promise<RecordOutcome>
  /** Unguarded: run behind the scheduler's mutex. */
  record(itemId: string): Promise<RecordOutcome>
  previewCleanup(): Promise<{ items: CleanupEntry[] }>
  /** Unguarded: run behind the scheduler's mutex, on fresh data. Throws `QueueConflictError` on a stale manifest. */
  cleanup(itemIds: string[]): Promise<CleanupOutcome>
}

export function createAfterPublication(options: AfterPublicationOptions): AfterPublication {
  const { store, config } = options

  async function planFor(itemId: string): Promise<PlanResult> {
    const [snapshot, outcomes] = await Promise.all([store.readManifest(), store.readOutcomes()])
    const entry = findItem(snapshot, itemId)
    if (!entry) return { ok: false, problems: [`No queued item ${itemId}.`] }
    const outcome = outcomes.get(itemId)
    if (!outcome) return { ok: false, problems: [`Item ${itemId} has no publication outcome yet.`] }
    const item = parseItem(entry)
    if (typeof item === 'string') {
      console.warn(`Queue item ${itemId} cannot be read: ${item}`)
      return { ok: false, problems: [`Item ${itemId} cannot be read: see the server log.`] }
    }
    const { kind, at, cf, files } = item
    if (options.files.contentDir === undefined) return { ok: false, problems: ['Set STUDIO_CONTENT to record a publication.'] }
    const round = await store.publishedRound(itemId, at).catch((error: Error) => {
      console.warn(`Could not read the round reports: ${error.message}`)
      return undefined
    })
    return planRecord({
      contentDir: options.files.contentDir,
      states: options.files.states,
      cf,
      permalink: outcome.permalink,
      date: dayIn(round ?? at, at),
      account: config.account,
      format: queueFormat(kind, files.length),
      itemId,
    })
  }

  async function previewRecord(itemId: string): Promise<RecordOutcome> {
    const planned = await planFor(itemId)
    if (!planned.ok) return { status: 'refused', problems: planned.problems }
    return { status: 'planned', publication: planned.plan.publication, changes: planned.plan.changes }
  }

  async function tryToRecord(itemId: string): Promise<RecordOutcome> {
    const planned = await planFor(itemId)
    if (!planned.ok) return { status: 'refused', problems: planned.problems }
    await applyRecord(planned.plan)
    return { status: 'recorded', publication: planned.plan.publication, changes: planned.plan.changes }
  }

  async function previewCleanup(): Promise<{ items: CleanupEntry[] }> {
    const [snapshot, outcomes] = await Promise.all([store.readManifest(), store.readOutcomes()])
    const entries: CleanupEntry[] = []
    for (const entry of snapshot.items) {
      const { id, name, keys } = (entry ?? {}) as Record<string, unknown>
      if (typeof id !== 'string' || !outcomes.has(id)) continue
      const planned = await planFor(id)
      const recorded = planned.ok && planned.plan.changes.length === 0
      entries.push({
        id,
        name: typeof name === 'string' ? name : id,
        keys: Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string') : [],
        warnings: recorded ? [] : ['Not recorded in the project yet: once cleaned up it can only be recorded by hand.'],
      })
    }
    return { items: entries }
  }

  async function tryToCleanup(itemIds: string[]): Promise<CleanupOutcome> {
    const [snapshot, outcomes] = await Promise.all([store.readManifest(), store.readOutcomes()])
    const queued = new Set(snapshot.items.map((entry) => (entry as { id?: unknown } | null)?.id))
    const waiting = itemIds.filter((id) => queued.has(id) && !outcomes.has(id))
    if (waiting.length > 0) return { status: 'refused', problems: waiting.map((id) => `Item ${id} has no publication outcome: cleanup leaves it.`) }
    // An item no longer in the manifest was already cleaned up.
    const ids = [...new Set(itemIds.filter((id) => queued.has(id)))]
    if (ids.length === 0) return { status: 'refused', problems: ['Nothing to clean up.'] }
    const { items } = await store.removeItems(ids, snapshot.revision)
    return {
      status: 'cleaned',
      items: items.map((item) => ({ id: item.id, name: item.name, keys: Array.isArray(item.keys) ? item.keys : [], warnings: [] })),
    }
  }

  return { previewRecord, record: tryToRecord, previewCleanup, cleanup: tryToCleanup }
}

/** The day of `moment` in the offset `at` is written with, `YYYY-MM-DD`. */
function dayIn(moment: string, at: string): string {
  const offset = /([+-])(\d{2}):(\d{2})$/.exec(at)
  const minutes = offset ? (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3])) : 0
  return new Date(Date.parse(moment) + minutes * 60_000).toISOString().slice(0, 10)
}
