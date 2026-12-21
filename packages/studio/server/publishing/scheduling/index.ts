/**
 * Schedule and unschedule: a post of the calendar is checked (`checks.ts`),
 * then its rendered files and the item go to a queue store (`store.ts`).
 * Scheduling writes, moves and renames nothing in the project: the files are
 * copied into the store.
 *
 * After publication, two more actions, each previewed first
 * (`afterPublication.ts`): record a published item in its post folder, and
 * clean up the queue. Every write of the scheduler, those two included, runs
 * behind one in-process mutex. Once an item is recorded, the calendar is
 * loaded again, so its Insights steps follow the new record right away.
 */
import { join } from 'node:path'
import type { CalendarPost, Format } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { calendarId, contentId, follow, isRealDay } from '../../../shared/postIdentity'
import { readPostFiles, type PostDetailsOptions } from '../details'
import { isMoment } from '../../../../../contracts/queue/manifest'
import { parseItem, queueItems } from './manifest'
import { ContainersUnreadableError } from './queueFiles'
import { listNames, readText, realPathInside } from '../../fs'
import { createAfterPublication, type CleanupEntry, type CleanupOutcome, type RecordOutcome } from './afterPublication'
import { nowIn, offsetIn } from '../../../shared/timeZone'
import { cleanOptions, optionsProblem, type PublishingOptions } from '../../../shared/publishingOptions'
import { coverMoment } from '../handoff'
import {
  mediaFiles,
  momentAt,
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
  type NewQueueEntry,
  type QueueFile,
  type QueueStore,
  type Revision,
} from './store'
import type { QueueItem } from '../../../../../contracts/queue/manifest'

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
  | ({ status: 'scheduled'; item: QueueItem } & CheckResult)
  | ({ status: 'refused' } & CheckResult)

export type MoveOutcome = ({ status: 'moved'; item: QueueItem } & CheckResult) | ({ status: 'refused' } & CheckResult)

/** A post of a batch as the preview plans it: its slot, or why it gets none. */
export interface BatchEntry {
  /** The calendar id the batch was asked for. */
  post: string
  name: string
  /** The slot, an ISO 8601 moment; absent when the post is not queued. */
  at?: string
  problems: string[]
  warnings: string[]
}

/** The plan of a batch, on the manifest at `revision`. */
export interface BatchPlan {
  entries: BatchEntry[]
  revision: Revision
}

/** A post to queue in a batch, at the slot the preview showed, with the publishing options the owner set. */
export interface BatchRequest {
  post: string
  /** The slot of the post's preview entry, an ISO 8601 moment. */
  at: string
  options?: unknown
}

export type BatchOutcome =
  | { status: 'scheduled'; items: QueueItem[]; entries: BatchEntry[] }
  | { status: 'refused'; problems: string[]; warnings: string[]; entries?: BatchEntry[] }

export type UnscheduleOutcome = { status: 'unscheduled'; item: QueueItem } | { status: 'refused'; problems: string[] }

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
  /** A day (`YYYY-MM-DD`) and a time (`HH:MM`) as a slot, with the profile time zone's offset on that day; undefined when either is not valid. */
  slotAt(day: string, time: string): string | undefined
  /**
   * Plan a batch without writing anything: each post, in the order given, at
   * the first free slot of its own day that passes its checks, the slots
   * picked for the posts before it counting as taken.
   */
  previewBatch(postIds: string[]): Promise<BatchPlan>
  /**
   * Plan the batch again on the manifest the preview read (`revision`) and
   * queue every post at the slot its preview showed (`at`) in one conditional
   * manifest write. Nothing is queued when one post is refused, when a
   * previewed slot is now in the past, when the plan gives a post another
   * slot, or when the queue changed since the preview.
   */
  scheduleBatch(posts: BatchRequest[], revision: Revision): Promise<BatchOutcome>
  /** Move a queued item to a day at the wall time it is queued at in the profile's time zone, with that zone's offset on the new day. */
  moveToDay(itemId: string, day: string): Promise<MoveOutcome>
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

/** The problems of a slot itself, left out when a post gets no slot: `NO_SLOT` says it instead. */
const SLOT_PROBLEM = /^The slot (is in the past|is taken by item)/
const NO_SLOT = 'No free slot on its day: open the post to pick one.'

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
    const post = follow(postId, (await options.loadCalendar()).posts)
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
    if (!isMoment(at)) {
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
    if (!isMoment(at)) {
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
    if (!isMoment(at)) return refused(['The slot is not an ISO 8601 moment with its offset.'])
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
    const post = item.cf ? follow(calendarId(item.cf, format), (await options.loadCalendar()).posts) : undefined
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

  function slotAt(day: string, time: string): string | undefined {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRealDay(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return undefined
    return momentAt(day, time, offsetIn(config.timeZone, day, time))
  }

  interface PlannedPost {
    entry: BatchEntry
    queued?: { post: CalendarPost; folder: string; candidate: ScheduleCandidate; id: string }
  }

  /** Plan the posts on one read of the calendar and the manifest; each pick is taken for the posts after it. */
  async function planBatch(postIds: string[]): Promise<{ planned: PlannedPost[]; snapshot: ManifestSnapshot }> {
    const [calendar, snapshot, outcomes] = await Promise.all([options.loadCalendar(), store.readManifest(), store.readOutcomes()])
    const queue = queuedMoments(snapshot, outcomes)
    const ids = new Set<string>()
    const offset = (date: string, time: string) => offsetIn(config.timeZone, date, time)
    const planned: PlannedPost[] = []
    for (const postId of postIds) {
      const post = follow(postId, calendar.posts)
      if (!post) {
        planned.push({ entry: { post: postId, name: postId, problems: [`No post ${postId} on the calendar.`], warnings: [] } })
        continue
      }
      const entry: BatchEntry = { post: postId, name: post.name, problems: [], warnings: [] }
      const { candidate, folder } = await candidateOf(post, `${post.date}T00:00:00Z`)
      const at = suggestSlots(candidate, queue, config, now(), { from: post.date, days: 1, offset })[0]
      const result = await validate({ post, candidate: { ...candidate, at: at ?? candidate.at }, queue, snapshot, outcomes, folder })
      const problems = at ? result.problems : [...result.problems.filter((problem) => !SLOT_PROBLEM.test(problem)), NO_SLOT]
      if (problems.length > 0 || !folder || !at) {
        planned.push({ entry: { ...entry, problems: problems.length > 0 ? problems : ['The post has no rendered files.'] } })
        continue
      }
      const id = freeId(`${at.slice(0, 10)}-${postName(post.cf)}-${post.kind}`, snapshot, outcomes, ids)
      ids.add(id)
      queue.push({ id, cf: post.cf, format: post.kind, at, published: false })
      planned.push({ entry: { ...entry, at, warnings: result.warnings }, queued: { post, folder, candidate: { ...candidate, at }, id } })
    }
    return { planned, snapshot }
  }

  async function tryToScheduleBatch(posts: BatchRequest[], revision: Revision): Promise<BatchOutcome> {
    const refused = (problems: string[], entries?: BatchEntry[]): BatchOutcome => ({ status: 'refused', problems, warnings: [], ...(entries && { entries }) })
    if (posts.length === 0) return refused(['The batch has no posts.'])
    const { planned, snapshot } = await planBatch(posts.map((entry) => entry.post))
    if (snapshot.revision !== revision) return refused(['The queue changed since the preview: preview the batch again.'])
    const entries = planned.map((plan) => plan.entry)
    // The owner confirmed the slots the preview showed: a slot gone by, or one the plan no longer gives, is not what they confirmed.
    const past = planned.flatMap(({ entry }, index) =>
      Date.parse(posts[index].at) <= now().getTime() ? [`${entry.name}: the slot the preview showed, ${posts[index].at}, is in the past: preview the batch again.`] : [])
    if (past.length > 0) return refused(past, entries)
    const moved = planned.flatMap(({ entry }, index) =>
      entry.at !== undefined && entry.at !== posts[index].at
        ? [`${entry.name}: the preview showed it at ${posts[index].at}, the plan now gives ${entry.at}: preview the batch again.`]
        : [])
    if (moved.length > 0) return refused(moved, entries)
    const blocked = planned.filter((plan) => !plan.queued)
    if (blocked.length > 0) return refused(blocked.map(({ entry }) => `${entry.name}: ${entry.problems.join(' ')}`), entries)
    const additions: NewQueueEntry[] = []
    for (const [index, plan] of planned.entries()) {
      const { post, folder, candidate, id } = plan.queued!
      const files = queueFiles(post, folder, candidate.rendered)
      const itemOptionsOf = await itemOptions(posts[index].options, post, folder, files)
      if (itemOptionsOf && 'problem' in itemOptionsOf) return refused([`${post.name}: ${itemOptionsOf.problem}`], entries)
      additions.push({
        item: {
          id,
          kind: post.kind === 'reel' ? 'reel' : 'post',
          at: candidate.at,
          name: post.name,
          cf: post.cf,
          caption: candidate.caption ?? '',
          ...(itemOptionsOf && { options: itemOptionsOf }),
        },
        files,
      })
    }
    const { items } = await store.addItems(additions, snapshot.revision)
    return { status: 'scheduled', items, entries }
  }

  async function tryToMoveToDay(itemId: string, day: string): Promise<MoveOutcome> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !isRealDay(day)) {
      return { status: 'refused', problems: ['The day is not a YYYY-MM-DD calendar day.'], warnings: [] }
    }
    const entry = findItem(await store.readManifest(), itemId)
    if (entry === undefined) return { status: 'refused', problems: [`No queued item ${itemId}.`], warnings: [] }
    const item = parseItem(entry)
    if (typeof item === 'string') return { status: 'refused', problems: [`Item ${itemId} cannot be read (${item}): it stays where it is.`], warnings: [] }
    // The wall time the item is queued at in the profile's time zone, whatever offset its `at` is written with.
    const time = nowIn(config.timeZone, new Date(item.at)).slice(11, 16)
    return tryToMove(itemId, slotAt(day, time) ?? '')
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
    slotAt,
    async previewBatch(postIds) {
      const { planned, snapshot } = await planBatch(postIds)
      return { entries: planned.map((plan) => plan.entry), revision: snapshot.revision }
    },
    scheduleBatch: (posts, revision) => serially(() => onFreshData(() => tryToScheduleBatch(posts, revision))),
    moveToDay: (itemId, day) => serially(() => onFreshData(() => tryToMoveToDay(itemId, day))),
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
    record: (itemId) =>
      serially(async () => {
        const outcome = await afterPublication.record(itemId)
        // The calendar's Insights steps resolve the new record's media and write the follow list at once (`followList.ts`).
        if (outcome.status === 'recorded') await options.loadCalendar().catch(() => undefined)
        return outcome
      }),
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
function freeId(base: string, snapshot: ManifestSnapshot, outcomes: ReadonlyMap<string, unknown>, picked: ReadonlySet<string> = new Set()): string {
  const taken = new Set(snapshot.items.map((entry) => (entry as { id?: unknown } | null)?.id))
  const free = (id: string) => !taken.has(id) && !outcomes.has(id) && !picked.has(id)
  if (free(base)) return base
  let suffix = 2
  while (!free(`${base}-${suffix}`)) suffix++
  return `${base}-${suffix}`
}

/** The items of the manifest the publisher will publish: the entries it skips take no slot. */
function queuedMoments(snapshot: ManifestSnapshot, outcomes: ReadonlyMap<string, unknown>): QueuedMoment[] {
  return queueItems(snapshot.items).items.map(({ id, kind, at, cf, files }) => ({
    id,
    cf: cf ?? '',
    format: queueFormat(kind, files.length),
    at,
    published: outcomes.has(id),
  }))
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
  return contentId(cf)
}
