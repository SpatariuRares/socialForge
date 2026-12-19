/**
 * Schedule and unschedule: the one write action of Studio. A post of the
 * calendar is checked (`checks.ts`), then its rendered files and the item
 * go to a queue store (`store.ts`). Nothing in the project is written,
 * moved or renamed: the files are copied into the store.
 */
import { realpath } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { CalendarPost, Format } from '../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { postFolder, undatedId } from '../checks'
import { readPostFiles, type PostDetailsOptions } from '../details'
import { listNames, readText } from '../fs'
import { mediaFiles, queueFormat, scheduleChecks, suggestSlots, type CheckResult, type QueuedMoment, type ScheduleCandidate } from './checks'
import type { SchedulingConfig } from './config'
import { QueueConflictError, QueueItemNotFoundError, type ManifestSnapshot, type QueueItemRecord, type QueueStore } from './store'

export interface SchedulerOptions {
  store: QueueStore
  /** The calendar, with the readiness of each post (`withReadiness`). */
  loadCalendar: CalendarSource
  /** Where the post files are, as the details panel finds them. */
  files: PostDetailsOptions
  config: SchedulingConfig
  /** Defaults to the clock. */
  now?: () => Date
}

export type ScheduleOutcome =
  | ({ status: 'scheduled'; item: QueueItemRecord } & CheckResult)
  | ({ status: 'refused' } & CheckResult)

export type UnscheduleOutcome = { status: 'unscheduled'; item: QueueItemRecord } | { status: 'refused'; problems: string[] }

export interface Scheduler {
  /** The checks of a post at a slot, without writing anything. */
  check(postId: string, at: string): Promise<CheckResult>
  /** The free slots for a post over `days` days from `from` (`YYYY-MM-DD`). */
  slots(postId: string, from: string, days: number): Promise<string[]>
  /** Check, then queue the post at the slot when nothing blocks it. */
  schedule(postId: string, at: string): Promise<ScheduleOutcome>
  /** Remove a queued item that has not gone out. */
  unschedule(itemId: string): Promise<UnscheduleOutcome>
}

/** `at`: an ISO 8601 moment with its offset, as the queue contract writes it. */
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

interface Prepared {
  post: CalendarPost
  candidate: ScheduleCandidate
  queue: QueuedMoment[]
  snapshot: ManifestSnapshot
  folder?: string
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const now = options.now ?? (() => new Date())
  const { store, config } = options
  let last: Promise<unknown> = Promise.resolve()
  /** Run `work` after every write started before it: an in-process mutex. */
  function serially<T>(work: () => Promise<T>): Promise<T> {
    const run = last.then(work, work)
    last = run.catch(() => undefined)
    return run
  }

  async function prepare(postId: string, at: string): Promise<Prepared | CheckResult> {
    const post = findPost((await options.loadCalendar()).posts, postId)
    if (!post) return { problems: [`No post ${postId} on the calendar.`], warnings: [] }
    const [snapshot, published] = await Promise.all([store.readManifest(), store.readPublished()])
    const { copy, folders } = await readPostFiles(post, options.files)
    const folder = await renderedFolder(folders, post.kind)
    const rendered = folder ? ((await listNames(folder, { files: true })) ?? []) : []
    const caption = typeof copy?.caption === 'string' && copy.caption.trim() !== '' ? copy.caption : await captionFile(folders)
    const candidate: ScheduleCandidate = {
      cf: post.cf,
      format: post.kind,
      readiness: post.readiness,
      published: post.state === 'published' || post.readiness === 'published',
      at,
      caption: caption?.trim(),
      rendered,
    }
    return { post, candidate, queue: queuedMoments(snapshot, published), snapshot, folder }
  }

  async function check(postId: string, at: string): Promise<CheckResult> {
    if (!AT.test(at) || Number.isNaN(Date.parse(at))) {
      return { problems: ['The slot is not an ISO 8601 moment with its offset.'], warnings: [] }
    }
    const prepared = await prepare(postId, at)
    if (!('candidate' in prepared)) return prepared
    return scheduleChecks(prepared.candidate, prepared.queue, config, now())
  }

  async function tryToSchedule(postId: string, at: string): Promise<ScheduleOutcome> {
    if (!AT.test(at) || Number.isNaN(Date.parse(at))) {
      return { status: 'refused', problems: ['The slot is not an ISO 8601 moment with its offset.'], warnings: [] }
    }
    const prepared = await prepare(postId, at)
    if (!('candidate' in prepared)) return { status: 'refused', ...prepared }
    const result = scheduleChecks(prepared.candidate, prepared.queue, config, now())
    if (result.problems.length > 0 || !prepared.folder) return { status: 'refused', ...result }
    const { post, folder } = prepared
    const name = postName(post.cf)
    const media = mediaFiles(post.kind, prepared.candidate.rendered)
    const outside = await outsideProject(folder, media, projectRoots(options.files))
    if (outside.length > 0) {
      return { status: 'refused', problems: [`A rendered file is outside the project: ${outside.join(', ')}.`], warnings: result.warnings }
    }
    const files = media.map((file) => ({ path: join(folder, file), name: `${name}-${file}` }))
    const { item } = await store.addItem(
      {
        id: `${at.slice(0, 10)}-${name}-${post.kind}`,
        kind: post.kind === 'reel' ? 'reel' : 'post',
        at,
        name: post.name,
        cf: post.cf,
        caption: prepared.candidate.caption ?? '',
      },
      files,
      prepared.snapshot.revision,
    )
    return { status: 'scheduled', item, ...result }
  }

  async function tryToUnschedule(itemId: string): Promise<UnscheduleOutcome> {
    const [snapshot, published] = await Promise.all([store.readManifest(), store.readPublished()])
    if (published.has(itemId)) return { status: 'refused', problems: [`Item ${itemId} is already published: it stays in the queue.`] }
    try {
      const { item } = await store.removeItem(itemId, snapshot.revision)
      return { status: 'unscheduled', item }
    } catch (error) {
      if (error instanceof QueueItemNotFoundError) return { status: 'refused', problems: [`No queued item ${itemId}.`] }
      throw error
    }
  }

  return {
    check,
    async slots(postId, from, days) {
      const prepared = await prepare(postId, `${from}T00:00:00Z`)
      if (!('candidate' in prepared)) return []
      return suggestSlots(prepared.candidate, prepared.queue, config, now(), { from, days })
    },
    // One write at a time, checks included, so each one is checked on the manifest it writes.
    // The store's expected revision stays the guard against another process.
    schedule: (postId, at) => serially(() => onFreshData(() => tryToSchedule(postId, at))),
    unschedule: (itemId) => serially(() => onFreshData(() => tryToUnschedule(itemId))),
  }
}

/** Run a write once more on fresh data when the manifest changed under it; refuse after that. */
async function onFreshData<T>(write: () => Promise<T>): Promise<T | { status: 'refused'; problems: string[]; warnings: string[] }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await write()
    } catch (error) {
      if (!(error instanceof QueueConflictError)) throw error
    }
  }
  return { status: 'refused', problems: ['The queue changed while scheduling: try again.'], warnings: [] }
}

/**
 * The post of a calendar id. A post another source took over (the queue
 * item of a scheduled post wins its date) is found by its own `<cf>#<format>`
 * among the sources the winner lists in `alsoIn`.
 */
function findPost(posts: CalendarPost[], id: string): CalendarPost | undefined {
  const exact = posts.find((post) => post.id === id)
  if (exact) return exact
  const cf = id.slice(0, id.lastIndexOf('#'))
  const kind = id.slice(id.lastIndexOf('#') + 1)
  return posts.find((post) => post.kind === kind && cf !== '' && post.alsoIn?.some((entry) => entry.cf === cf))
}

/** The folders a rendered file may really live in: the content, renders and scheduled folders. */
function projectRoots(files: PostDetailsOptions): string[] {
  return [files.contentDir, files.rendersDir, ...(files.datedFolders ?? []).map((folder) => folder.dir)].filter(
    (dir): dir is string => dir !== undefined,
  )
}

/** The files whose real path, symbolic links followed, is not inside the real path of a project folder. */
async function outsideProject(folder: string, names: string[], roots: string[]): Promise<string[]> {
  const real = async (path: string) => realpath(path).catch(() => undefined)
  const realRoots = (await Promise.all(roots.map(real))).filter((root): root is string => root !== undefined)
  const outside: string[] = []
  for (const name of names) {
    const path = await real(join(folder, name))
    if (path === undefined || !realRoots.some((root) => path.startsWith(root + sep))) outside.push(name)
  }
  return outside
}

/** The items of the manifest the checks can read; the others are skipped. */
function queuedMoments(snapshot: ManifestSnapshot, published: Set<string>): QueuedMoment[] {
  return snapshot.items.flatMap((entry) => {
    const { id, kind, at, cf, files } = (entry ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || (kind !== 'reel' && kind !== 'post') || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return []
    const count = Array.isArray(files) ? files.length : 0
    return [{ id, cf: typeof cf === 'string' ? cf : '', format: queueFormat(kind, count), at, published: published.has(id) }]
  })
}

/** The first folder that holds a rendered file of the format, else the first that exists. */
async function renderedFolder(folders: string[], format: Format): Promise<string | undefined> {
  let first: string | undefined
  for (const folder of folders) {
    const names = await listNames(folder, { files: true })
    if (names === undefined) continue
    first ??= folder
    if (mediaFiles(format, names).length > 0) return folder
  }
  return first
}

async function captionFile(folders: string[]): Promise<string | undefined> {
  for (const folder of folders) {
    const text = await readText(join(folder, 'caption.txt'))
    if (text !== undefined && text.trim() !== '') return text
  }
  return undefined
}

/** The post's name in item ids and file names: its folder without the date. */
function postName(cf: string): string {
  const folder = postFolder(cf)
  return undatedId(folder) ?? folder
}
