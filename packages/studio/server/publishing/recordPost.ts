/**
 * Record a post published outside Studio, the same way a published queue
 * item is recorded (`scheduling/record.ts`): `publication.json` in the post
 * folder, then the folder moved to the published state, previewed first.
 *
 * The permalink is the one Instagram gave the post published elsewhere
 * (`publishedElsewhere`), or the one the owner pastes to mark a post as
 * published by hand, with the moment it went out (`at`, in the profile's
 * time zone). A post published by hand can still be a draft: it moves from
 * drafts to published too.
 *
 * A post with a dated delivery in a scheduled folder (`programmati/<date>-<id>`)
 * also has it moved to the published folder of its format, renamed to the
 * publication day (`pubblicati/<day>-<id>`), with its render link and metadata
 * paths (`planning/move.ts`), so the calendar no longer shows it planned on
 * its old day. Without a published folder of its format the delivery stays.
 *
 * Once recorded, the calendar is loaded again: its Insights steps resolve the
 * new record's media and write the collector's follow list right away
 * (`mediaResolution.ts`, `followList.ts`), so a post never opened in Studio
 * again is still read at its first checkpoint.
 */
import { join } from 'node:path'
import { todayIn } from '../../shared/timeZone'
import type { CalendarPost } from '../../shared/calendar'
import type { CalendarSource } from './calendar'
import { isRealDay, postFolder, readDatePrefix, undatedId } from '../../shared/postIdentity'
import type { PostDetailsOptions } from './details'
import { parsePermalink } from './permalink'
import { entry } from './planning/targets'
import { moveDelivery } from './planning/move'
import type { RecordOutcome } from './scheduling/afterPublication'
import { applyRecord, planRecord, type RecordPlan } from './scheduling/record'
import type { DatedFolder } from './sources/datedFolders'
import type { MediaRead } from './sources/instagram'

export interface PostRecorderOptions {
  /** The calendar with the Instagram media placed (`withInstagram`) and its Insights steps; loaded again after each record. */
  loadCalendar: CalendarSource
  files: PostDetailsOptions
  /** The profile's scheduled and published folders (`STUDIO_DATED_FOLDERS`). */
  datedFolders?: DatedFolder[]
  /** The account publication.json records (`STUDIO_INSTAGRAM_ACCOUNT`). */
  account?: string
  /** The profile's time zone: today, and the day of `at`. */
  timeZone?: string
  /** The account's media, to check a pasted permalink is one of its posts. */
  media?: MediaRead
  /** Defaults to today in `timeZone`. */
  today?: () => string
}

export interface PostRecordRequest {
  post: string
  /** Pasted by the owner; without it, the permalink Instagram gave the post. */
  permalink?: string
  /** When the post went out, `YYYY-MM-DDTHH:MM` in the profile's time zone; without it, the post's day. */
  at?: string
}

/** A record outcome; `verified` says whether Instagram confirmed the permalink is a post of the account. */
export type PostRecordOutcome =
  | (Extract<RecordOutcome, { status: 'planned' | 'recorded' }> & { verified: boolean })
  | Extract<RecordOutcome, { status: 'refused' }>

export interface PostRecorder {
  preview(request: PostRecordRequest): Promise<PostRecordOutcome>
  record(request: PostRecordRequest): Promise<PostRecordOutcome>
}

interface DeliveryMove {
  sourceRoot: string
  sourceName: string
  targetRoot: string
  targetName: string
  contentId: string
}

type Planned = { ok: true; plan: RecordPlan; delivery?: DeliveryMove; changes: string[]; verified: boolean } | { ok: false; problems: string[] }

/** `instagram.com/...` and `http://` written the way publication.json wants it. */
const normalized = (url: string) => url.trim().replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, 'https://www.instagram.com/')

const AT = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):[0-5]\d$/

export function createPostRecorder(options: PostRecorderOptions): PostRecorder {
  const today = options.today ?? (() => todayIn(options.timeZone))
  let last: Promise<unknown> = Promise.resolve()
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const run = last.then(work, work)
    last = run.catch(() => undefined)
    return run
  }

  /** Whether Instagram lists the permalink among the account's media; undefined when it cannot tell. */
  async function ofAccount(url: string): Promise<boolean | undefined> {
    if (!options.media) return undefined
    const code = parsePermalink(url)?.shortcode
    const has = (media: Awaited<ReturnType<MediaRead>>) =>
      Array.isArray(media) ? media.some((item) => parsePermalink(item.permalink)?.shortcode === code) : undefined
    // Published a minute ago: the media kept may predate it, so a miss reads them afresh.
    return has(await options.media(false)) || has(await options.media(true))
  }

  async function planFor({ post: postId, permalink: pasted, at }: PostRecordRequest): Promise<Planned> {
    const refuse = (problem: string): Planned => ({ ok: false, problems: [problem] })
    if (options.files.contentDir === undefined) return refuse('Set STUDIO_CONTENT to record a publication.')
    let day: string | undefined
    if (at !== undefined) {
      const match = AT.exec(at)
      if (!match || !isRealDay(match[1])) return refuse('Choose the date and time the post went out.')
      day = match[1]
      if (day > today()) return refuse(`The publication date ${day} is after today.`)
    }
    const calendar = await options.loadCalendar()
    const post = calendar.posts.find((item) => item.id === postId)
    if (!post) return refuse(`No post ${postId} on the calendar.`)
    if (post.queueItem) return refuse(`Post ${post.name} is in the queue: record it from its queue item.`)
    const permalink = pasted?.trim() ? normalized(pasted) : post.published?.permalink
    if (!permalink) return refuse('Paste the Instagram permalink of the post.')
    if (!parsePermalink(permalink)) return refuse(`${pasted ?? permalink} is not an Instagram post permalink.`)
    const date = day ?? (pasted?.trim() ? today() : post.date)

    let verified = !pasted?.trim() && post.publishedElsewhere === true
    if (!verified) {
      const found = await ofAccount(permalink)
      if (found === false) return refuse(`${permalink} is not a post of @${options.account ?? 'this account'} on Instagram.`)
      verified = found === true
    }

    const planned = await planRecord({
      contentDir: options.files.contentDir,
      states: options.files.states,
      cf: post.cf,
      permalink,
      date,
      account: options.account,
      format: post.kind,
      itemId: post.id,
      fromDrafts: true,
    })
    if (!planned.ok) return planned
    const delivery = await deliveryOf(post, date)
    if (typeof delivery === 'string') return refuse(delivery)
    const changes = [
      ...planned.plan.changes,
      ...(delivery ? [`Move ${delivery.label}/${delivery.move.sourceName} to ${delivery.targetLabel}/${delivery.move.targetName}`] : []),
    ]
    return { ok: true, plan: planned.plan, delivery: delivery?.move, changes, verified }
  }

  /** The dated delivery of the post and where it goes once published; a problem when it cannot go there. */
  async function deliveryOf(post: CalendarPost, date: string): Promise<{ move: DeliveryMove; label: string; targetLabel: string } | string | undefined> {
    const folders = options.datedFolders ?? []
    const scheduled = [post.cf, ...(post.alsoIn ?? []).map((other) => other.cf)].flatMap((cf) => {
      const name = postFolder(cf)
      const folder = folders.find((f) => f.state !== 'published' && f.kind === post.kind && `${f.label}/${name}` === cf)
      return folder && readDatePrefix(name).status === 'dated' ? [{ folder, name }] : []
    })
    if (scheduled.length !== 1) return undefined
    const targets = folders.filter((f) => f.state === 'published' && f.kind === post.kind)
    if (targets.length !== 1) return undefined
    const { folder, name } = scheduled[0]
    const contentId = undatedId(name)!
    const targetName = `${date}-${contentId}`
    if (await entry(join(targets[0].dir, targetName))) return `${targets[0].label}/${targetName} already exists: nothing was changed.`
    return {
      move: { sourceRoot: folder.dir, sourceName: name, targetRoot: targets[0].dir, targetName, contentId },
      label: folder.label,
      targetLabel: targets[0].label,
    }
  }

  async function apply(planned: Extract<Planned, { ok: true }>): Promise<void> {
    const { delivery } = planned
    const rendersDir = options.files.rendersDir
    if (delivery) await moveDelivery({ ...delivery, rendersDir })
    try {
      await applyRecord(planned.plan)
    } catch (error) {
      // The post stayed where it was: its delivery goes back too.
      if (delivery) {
        await moveDelivery({
          sourceRoot: delivery.targetRoot,
          sourceName: delivery.targetName,
          targetRoot: delivery.sourceRoot,
          targetName: delivery.sourceName,
          contentId: delivery.contentId,
          rendersDir,
        })
      }
      throw error
    }
  }

  return {
    async preview(request) {
      const planned = await planFor(request)
      if (!planned.ok) return { status: 'refused', problems: planned.problems }
      return { status: 'planned', publication: planned.plan.publication, changes: planned.changes, verified: planned.verified }
    },
    record: (request) =>
      serially(async () => {
        const planned = await planFor(request)
        if (!planned.ok) return { status: 'refused', problems: planned.problems }
        await apply(planned)
        // The record is done: what its calendar load reports (a follow list not written) shows at the next load too.
        await options.loadCalendar().catch(() => undefined)
        return { status: 'recorded', publication: planned.plan.publication, changes: planned.changes, verified: planned.verified }
      }),
  }
}
