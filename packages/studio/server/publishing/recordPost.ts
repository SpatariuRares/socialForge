/**
 * Record a post published outside Studio, the same way a published queue
 * item is recorded (`scheduling/record.ts`): `publication.json` in the post
 * folder, then the folder moved to the published state, previewed first.
 *
 * The permalink is the one Instagram gave the post published elsewhere
 * (`publishedElsewhere`), or the one the owner pastes to mark a post as
 * published by hand. The date is the post's day on the calendar, its format
 * the post's format.
 */
import type { CalendarSource } from './calendar'
import type { PostDetailsOptions } from './details'
import { parsePermalink } from './permalink'
import type { RecordOutcome } from './scheduling/afterPublication'
import { applyRecord, planRecord, type PlanResult } from './scheduling/record'

export interface PostRecorderOptions {
  /** The calendar with the Instagram media placed (`withInstagram`). */
  loadCalendar: CalendarSource
  files: PostDetailsOptions
  /** The account publication.json records (`STUDIO_INSTAGRAM_ACCOUNT`). */
  account?: string
}

export interface PostRecordRequest {
  post: string
  /** Pasted by the owner; without it, the permalink Instagram gave the post. */
  permalink?: string
}

export interface PostRecorder {
  preview(request: PostRecordRequest): Promise<RecordOutcome>
  record(request: PostRecordRequest): Promise<RecordOutcome>
}

/** `instagram.com/...` and `http://` written the way publication.json wants it. */
const normalized = (url: string) => url.trim().replace(/^(?:https?:\/\/)?(?:www\.)?instagram\.com\//i, 'https://www.instagram.com/')

export function createPostRecorder(options: PostRecorderOptions): PostRecorder {
  let last: Promise<unknown> = Promise.resolve()
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const run = last.then(work, work)
    last = run.catch(() => undefined)
    return run
  }

  async function planFor({ post: postId, permalink: pasted }: PostRecordRequest): Promise<PlanResult> {
    const refuse = (problem: string): PlanResult => ({ ok: false, problems: [problem] })
    if (options.files.contentDir === undefined) return refuse('Set STUDIO_CONTENT to record a publication.')
    const calendar = await options.loadCalendar()
    const post = calendar.posts.find((entry) => entry.id === postId)
    if (!post) return refuse(`No post ${postId} on the calendar.`)
    if (post.queueItem) return refuse(`Post ${post.name} is in the queue: record it from its queue item.`)
    const permalink = pasted?.trim() ? normalized(pasted) : post.published?.permalink
    if (!permalink) return refuse('Paste the Instagram permalink of the post.')
    if (!parsePermalink(permalink)) return refuse(`${pasted ?? permalink} is not an Instagram post permalink.`)
    return planRecord({
      contentDir: options.files.contentDir,
      states: options.files.states,
      cf: post.cf,
      permalink,
      date: post.date,
      account: options.account,
      format: post.kind,
      itemId: post.id,
    })
  }

  return {
    async preview(request) {
      const planned = await planFor(request)
      if (!planned.ok) return { status: 'refused', problems: planned.problems }
      return { status: 'planned', publication: planned.plan.publication, changes: planned.plan.changes }
    },
    record: (request) =>
      serially(async () => {
        const planned = await planFor(request)
        if (!planned.ok) return { status: 'refused', problems: planned.problems }
        await applyRecord(planned.plan)
        return { status: 'recorded', publication: planned.plan.publication, changes: planned.plan.changes }
      }),
  }
}
