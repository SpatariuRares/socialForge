/**
 * Schedule and unschedule: a post of the calendar is checked (`checks.ts`),
 * then its rendered files and the item go to a queue store (`store.ts`).
 * Scheduling writes, moves and renames nothing in the project: the files are
 * copied into the store.
 *
 * After publication, two more actions, each previewed first
 * (`afterPublication.ts`): record a published item in its post folder, and
 * clean up the queue. Every write of the scheduler, those two included, runs
 * behind one in-process mutex.
 */
import { join } from 'node:path'
import type { CalendarPost, Format } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { postFolder, undatedId } from '../checks'
import { readPostFiles, type PostDetailsOptions } from '../details'
import { ContainersUnreadableError, parseItem } from '../sources/queue'
import { listNames, readText, realPathInside } from '../../fs'
import { createAfterPublication, type CleanupEntry, type CleanupOutcome, type RecordOutcome } from './afterPublication'
import { offsetIn } from '../../../shared/timeZone'
import { cleanOptions, optionsProblem, type PublishingOptions } from '../../../shared/publishingOptions'
import { coverMoment } from '../handoff'
import {
  mediaFiles,
  queueFormat,
  scheduleChecks,
  slotChecks,
  suggestSlots,
  type CheckResult,
  type QueuedMoment,
  type ScheduleCandidate,
} from './checks'
import type { SchedulingConfig } from './config'
import {
  findItem,
  QueueConflictError,
  QueueItemNotFoundError,
  type ManifestSnapshot,
  type QueueFile,
  type QueueItemRecord,
  type QueueStore,
} from './store'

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

export type MoveOutcome = ({ status: 'moved'; item: QueueItemRecord } & CheckResult) | ({ status: 'refused' } & CheckResult)

export type UnscheduleOutcome = { status: 'unscheduled'; item: QueueItemRecord } | { status: 'refused'; problems: string[] }

export type { CleanupEntry, CleanupOutcome, RecordOutcome } from './afterPublication'

export interface Scheduler {
  /** The checks of a post at a slot, without writing anything. */
  check(postId: string, at: string): Promise<CheckResult>
  /** The free slots for a post over `days` days from `from` (`YYYY-MM-DD`). */
  slots(postId: string, from: string, days: number): Promise<string[]>
  /**
   * Check, then queue the post at the slot when nothing blocks it, with its
   * publishing options (`options` of the queue contract) as the owner set
   * them; a reel with no cover gets the frame of ReelForge's `handoff.json`.
   */
  schedule(postId: string, at: string, options?: unknown): Promise<ScheduleOutcome>
  /**
   * Give a queued item that has not gone out a new moment, as one action:
   * the scheduling checks for the new slot (the item itself left out of the
   * queue), then one conditional manifest write. Its uploaded files are kept
   * when the rendered files have not changed.
   */
  move(itemId: string, at: string): Promise<MoveOutcome>
  /** Remove a queued item that has not gone out. */
  unschedule(itemId: string): Promise<UnscheduleOutcome>
  /** What recording a published item in its post folder would change, without writing anything. */
  previewRecord(itemId: string): Promise<RecordOutcome>
  /** Write the item's publication.json and move its post to published, as the preview said. */
  record(itemId: string): Promise<RecordOutcome>
  /** The items cleanup would remove: those `published.json` records an outcome for. */
  previewCleanup(): Promise<{ items: CleanupEntry[] }>
  /** Remove these published items from the manifest, in one conditional write, then their files. */
  cleanup(itemIds: string[]): Promise<CleanupOutcome>
}

/** `at`: an ISO 8601 moment with its offset, as the queue contract writes it. */
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/

interface Prepared {
  post: CalendarPost
  candidate: ScheduleCandidate
  queue: QueuedMoment[]
  snapshot: ManifestSnapshot
  /** The ids published.json records an outcome for. */
  outcomes: ReadonlyMap<string, unknown>
  folder?: string
}

export function createScheduler(options: SchedulerOptions): Scheduler {
  const now = options.now ?? (() => new Date())
  const { store, config } = options
  const afterPublication = createAfterPublication({ store, files: options.files, config })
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
    const [snapshot, outcomes] = await Promise.all([store.readManifest(), store.readOutcomes()])
    return { post, ...(await candidateOf(post, at)), queue: queuedMoments(snapshot, outcomes), snapshot, outcomes }
  }

  /** The post as the checks see it at a slot, from its files; `caption` replaces the one of its files. */
  async function candidateOf(post: CalendarPost, at: string, caption?: string): Promise<{ candidate: ScheduleCandidate; folder?: string }> {
    const { copy, folders } = await readPostFiles(post, options.files)
    const folder = await renderedFolder(folders, post.kind)
    const rendered = folder ? ((await listNames(folder, { files: true })) ?? []) : []
    caption ??= typeof copy?.caption === 'string' && copy.caption.trim() !== '' ? copy.caption : await captionFile(folders)
    const candidate: ScheduleCandidate = {
      cf: post.cf,
      format: post.kind,
      readiness: post.readiness,
      published: post.state === 'published' || post.readiness === 'published',
      at,
      caption: caption?.trim(),
      rendered,
    }
    return { candidate, folder }
  }

  /** The files a post publishes, under the names they are queued with. */
  function queueFiles(post: CalendarPost, folder: string, rendered: string[]): QueueFile[] {
    const name = postName(post.cf)
    return mediaFiles(post.kind, rendered).map((file) => ({ path: join(folder, file), name: `${name}-${file}` }))
  }

  async function validate(prepared: Prepared): Promise<CheckResult> {
    const checked = scheduleChecks(prepared.candidate, prepared.queue, config, now())
    const result = store.mediaProblem ? { ...checked, problems: [store.mediaProblem, ...checked.problems] } : checked
    if (result.problems.length > 0 || !prepared.folder) return result
    const media = mediaFiles(prepared.post.kind, prepared.candidate.rendered)
    const outside = await outsideProject(prepared.folder, media, projectRoots(options.files, config.mediaRoots))
    if (outside.length > 0) return { problems: [`A rendered file is outside the project: ${outside.join(', ')}.`], warnings: result.warnings }
    return result
  }

  async function check(postId: string, at: string): Promise<CheckResult> {
    if (!AT.test(at) || Number.isNaN(Date.parse(at))) {
      return { problems: ['The slot is not an ISO 8601 moment with its offset.'], warnings: [] }
    }
    const prepared = await prepare(postId, at)
    if (!('candidate' in prepared)) return prepared
    return validate(prepared)
  }

  /** The options to queue with the post's `files`, cleaned up, with their defaults; or why they are not valid. */
  async function itemOptions(input: unknown, post: CalendarPost, folder: string, files: QueueFile[]): Promise<PublishingOptions | undefined | { problem: string }> {
    const kind = post.kind === 'reel' ? 'reel' : 'post'
    // A video slide of a carousel takes no alt text; a reel's is refused, never dropped.
    const options = cleanOptions(input ?? {}, kind === 'post' ? files.map((file) => file.name.endsWith('.mp4')) : [])
    const problem = optionsProblem(options, kind, files.length)
    if (problem) return { problem: `The publishing options are not valid: ${problem}.` }
    const valid = { ...(options as PublishingOptions) }
    if (kind === 'reel' && valid.thumb_offset === undefined && valid.cover_url === undefined) {
      const cover = await coverMoment(folder)
      if (cover !== undefined) valid.thumb_offset = Math.round(cover)
    }
    return Object.keys(valid).length > 0 ? valid : undefined
  }

  async function tryToSchedule(postId: string, at: string, input?: unknown): Promise<ScheduleOutcome> {
    if (!AT.test(at) || Number.isNaN(Date.parse(at))) {
      return { status: 'refused', problems: ['The slot is not an ISO 8601 moment with its offset.'], warnings: [] }
    }
    const prepared = await prepare(postId, at)
    if (!('candidate' in prepared)) return { status: 'refused', ...prepared }
    const result = await validate(prepared)
    if (result.problems.length > 0 || !prepared.folder) return { status: 'refused', ...result }
    const { post, folder } = prepared
    const name = postName(post.cf)
    const files = queueFiles(post, folder, prepared.candidate.rendered)
    const options = await itemOptions(input, post, folder, files)
    if (options && 'problem' in options) return { status: 'refused', problems: [options.problem], warnings: result.warnings }
    const { item } = await store.addItem(
      {
        id: freeId(`${at.slice(0, 10)}-${name}-${post.kind}`, prepared.snapshot, prepared.outcomes),
        kind: post.kind === 'reel' ? 'reel' : 'post',
        at,
        name: post.name,
        cf: post.cf,
        caption: prepared.candidate.caption ?? '',
        ...(options && { options }),
      },
      files,
      prepared.snapshot.revision,
    )
    return { status: 'scheduled', item, ...result }
  }

  /** Why an item cannot change: published, or a reel the publisher is processing. Undefined when it can. */
  async function lockedProblem(itemId: string, outcomes: ReadonlyMap<string, unknown>, stays: string): Promise<string | undefined> {
    if (outcomes.has(itemId)) return `Item ${itemId} is already published: ${stays}.`
    // A reel the publisher is processing: changing or removing it could break, or race, its publication.
    let processing: Set<string>
    try {
      processing = await store.readContainers()
    } catch (error) {
      if (!(error instanceof ContainersUnreadableError)) throw error
      return `${error.message}, so Studio cannot tell whether the publisher is processing item ${itemId}: ${stays}.`
    }
    if (processing.has(itemId)) return `Item ${itemId} is being processed by the publisher (containers.json lists its container): ${stays}.`
    return undefined
  }

  async function tryToMove(itemId: string, at: string): Promise<MoveOutcome> {
    const refused = (problems: string[], warnings: string[] = []): MoveOutcome => ({ status: 'refused', problems, warnings })
    if (!AT.test(at) || Number.isNaN(Date.parse(at))) return refused(['The slot is not an ISO 8601 moment with its offset.'])
    const [snapshot, outcomes] = await Promise.all([store.readManifest(), store.readOutcomes()])
    const entry = findItem(snapshot, itemId)
    if (entry === undefined) return refused([`No queued item ${itemId}.`])
    const item = parseItem(entry)
    if (typeof item === 'string') return refused([`Item ${itemId} cannot be read (${item}): it stays where it is.`])
    const locked = await lockedProblem(itemId, outcomes, 'it stays where it is')
    if (locked) return refused([locked])
    // The item itself is neither "slot taken" nor "too close" nor "already queued" for its new slot.
    const queue = queuedMoments({ items: snapshot.items.filter((other) => other !== entry), revision: snapshot.revision }, outcomes)
    const format = queueFormat(item.kind, item.files.length)
    const post = item.cf ? findPost((await options.loadCalendar()).posts, `${item.cf}#${format}`) : undefined
    let files: QueueFile[] | undefined
    let result: CheckResult
    if (post) {
      // The caption stays the queued one: editing it after queueing is unschedule, edit, schedule again.
      const { candidate, folder } = await candidateOf(post, at, item.caption)
      result = await validate({ post, candidate, queue, snapshot, outcomes, folder })
      if (result.problems.length > 0) return refused(result.problems, result.warnings)
      if (!folder) return refused(['The post has no rendered files.'], result.warnings)
      const local = queueFiles(post, folder, candidate.rendered)
      // Re-rendered slides keep the queued options only when they still fit them.
      const misfit = optionsMisfit(item.options, item.kind, local)
      if (misfit) {
        return refused(
          [`The slides changed since the item was queued and its publishing options no longer fit them (${misfit}): unschedule it and schedule it again.`],
          result.warnings,
        )
      }
      files = (await store.sameFiles(item.keys, local)) ? undefined : local
    } else {
      // A post this computer's project does not hold: only the slot can be checked, the files stay as uploaded.
      result = slotChecks({ cf: item.cf ?? '', format, published: false, at, rendered: [] }, queue, config, now())
      if (result.problems.length > 0) return refused(result.problems, result.warnings)
    }
    const moved = await store.moveItem(itemId, at, files, snapshot.revision)
    return { status: 'moved', item: moved.item, ...result }
  }

  async function tryToUnschedule(itemId: string): Promise<UnscheduleOutcome> {
    const [snapshot, outcomes] = await Promise.all([store.readManifest(), store.readOutcomes()])
    const locked = await lockedProblem(itemId, outcomes, 'it stays in the queue')
    if (locked) return { status: 'refused', problems: [locked] }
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
      const offset = (date: string, time: string) => offsetIn(config.timeZone, date, time)
      return suggestSlots(prepared.candidate, prepared.queue, config, now(), { from, days, offset })
    },
    // One write at a time, checks included, so each one is checked on the manifest it writes.
    // The store's expected revision stays the guard against another process.
    schedule: (postId, at, options) => serially(() => onFreshData(() => tryToSchedule(postId, at, options))),
    move: (itemId, at) => serially(() => onFreshData(() => tryToMove(itemId, at))),
    unschedule: (itemId) => serially(() => onFreshData(() => tryToUnschedule(itemId))),
    previewRecord: afterPublication.previewRecord,
    // Recording writes project files only: the queue is read, never written.
    record: (itemId) => serially(() => afterPublication.record(itemId)),
    previewCleanup: afterPublication.previewCleanup,
    cleanup: (itemIds) => serially(() => onFreshData(() => afterPublication.cleanup(itemIds))),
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

/** The folders a rendered file may really live in: project content, renders, scheduled folders and explicit extra media roots. */
export function projectRoots(files: PostDetailsOptions, mediaRoots: string[] = []): string[] {
  return [files.contentDir, files.rendersDir, ...(files.datedFolders ?? []).map((folder) => folder.dir), ...mediaRoots].filter(
    (dir): dir is string => dir !== undefined,
  )
}

/** The files whose real path, symbolic links followed, is not inside the real path of a project folder. */
async function outsideProject(folder: string, names: string[], roots: string[]): Promise<string[]> {
  const outside: string[] = []
  for (const name of names) if (!(await realPathInside(join(folder, name), roots))) outside.push(name)
  return outside
}

/** Why queued `options` do not fit the files an item would now publish (their count, a video slide with alt text), or undefined when they do. */
function optionsMisfit(options: PublishingOptions | undefined, kind: 'reel' | 'post', files: QueueFile[]): string | undefined {
  const problem = optionsProblem(options, kind, files.length)
  if (problem) return problem
  const video = files.findIndex((file, index) => file.name.endsWith('.mp4') && typeof options?.alt_text?.[index] === 'string')
  return video >= 0 && kind === 'post' ? `options.alt_text has text for slide ${video + 1}, now a video` : undefined
}

/**
 * `base`, or `base-2`, `base-3`... when the manifest or published.json
 * already holds it: the publisher skips an id published.json records, so a
 * post published once can be queued again under a new one.
 */
function freeId(base: string, snapshot: ManifestSnapshot, outcomes: ReadonlyMap<string, unknown>): string {
  const taken = new Set(snapshot.items.map((entry) => (entry as { id?: unknown } | null)?.id))
  const free = (id: string) => !taken.has(id) && !outcomes.has(id)
  if (free(base)) return base
  let suffix = 2
  while (!free(`${base}-${suffix}`)) suffix++
  return `${base}-${suffix}`
}

/** The items of the manifest the checks can read; the others are skipped. */
function queuedMoments(snapshot: ManifestSnapshot, outcomes: ReadonlyMap<string, unknown>): QueuedMoment[] {
  return snapshot.items.flatMap((entry) => {
    const { id, kind, at, cf, files } = (entry ?? {}) as Record<string, unknown>
    if (typeof id !== 'string' || (kind !== 'reel' && kind !== 'post') || typeof at !== 'string' || Number.isNaN(Date.parse(at))) return []
    const count = Array.isArray(files) ? files.length : 0
    return [{ id, cf: typeof cf === 'string' ? cf : '', format: queueFormat(kind, count), at, published: outcomes.has(id) }]
  })
}

/** The first folder that holds a rendered file of the format, else the first that exists. */
export async function renderedFolder(folders: string[], format: Format): Promise<string | undefined> {
  let first: string | undefined
  for (const folder of folders) {
    const names = await listNames(folder, { files: true })
    if (names === undefined) continue
    first ??= folder
    if (mediaFiles(format, names).length > 0) return folder
  }
  return first
}

/** The first caption.txt of the folders that is not blank. */
export async function captionFile(folders: string[]): Promise<string | undefined> {
  for (const folder of folders) {
    // A caption written on Windows ends its lines with CRLF: Instagram gets plain line breaks.
    const text = (await readText(join(folder, 'caption.txt')))?.replace(/\r\n?/g, '\n')
    if (text !== undefined && text.trim() !== '') return text
  }
  return undefined
}

/** The post's name in item ids and file names: its folder without the date. */
function postName(cf: string): string {
  const folder = postFolder(cf)
  return undatedId(folder) ?? folder
}
