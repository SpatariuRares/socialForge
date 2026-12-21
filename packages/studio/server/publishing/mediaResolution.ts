/**
 * Resolve each recorded publication (`publication.json`, by Studio, the
 * queue or a post published elsewhere) to the Instagram media of the
 * profile's account, so its Insights can be read later even when Studio never
 * queued it.
 *
 * The format of the media at the record's permalink (same shortcode, the
 * only one) is resolved from it. Each other format of the record is found
 * with the rule of a post published elsewhere (`publishedElsewhere`: same
 * day, then caption) among the account's media of that format, which must be
 * the only candidate. Either way the media is verified: published by the
 * record's `account`, of the format. A verified media is kept beside the post in `insights.json`, the
 * ReelForge inbound insights contract: one entry per format kind with `id`,
 * `permalink`, `published` (the media's time, ISO 8601 with offset), `hook`
 * (the caption's first line, when it has one) and `readings` (`{}` before
 * the first reading). An existing entry is never overwritten: only its
 * missing fields are added, and an entry that names another media is left
 * as it is and reported.
 *
 * A missing match, more than one candidate, another account or another
 * format changes no file: it becomes a Needs attention item
 * (`media-unresolved`) with the reason. It runs on every load of the
 * calendar, after the media were read (`withInstagram`), with the same
 * cached media and no token of its own: when they cannot be read, nothing is
 * resolved.
 *
 * With a connected queue, the `carousel` and `reel` entries of the recorded
 * posts' `insights.json` that hold a media id and its time become the follow
 * list of the analytics collector (`followList.ts`), written after each
 * resolution when it changed; a failed write is a problem of the calendar.
 * The readings the collector stored for those entries are then merged into
 * the same `insights.json` (`collectedReadings.ts`): a day already there is
 * never replaced, so a second load writes nothing.
 */
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { FollowedPost } from '../../../../contracts/analytics/follow'
import type { AttentionItem, CalendarPost, CalendarProblem, Format } from '../../shared/calendar'
import { readJson, readText } from '../fs'
import type { CalendarSource } from './calendar'
import { mergeCollectedReadings, type ReadingsReader } from './collectedReadings'
import { followedEntries, type FollowWriter } from './followList'
import { parsePermalink } from './permalink'
import { parsePublication, type Publication } from './publication'
import { datedMedia, firstCaptionLine, formatOf, publishedElsewhere, toIso, type InstagramMedia, type MediaRead } from './sources/instagram'

export const INSIGHTS_FILE = 'insights.json'

/** One entry of `insights.json`, as this step writes it. Other fields of an existing entry are kept. */
export interface InsightsEntry {
  id: string
  permalink: string
  published: string
  hook?: string
  readings: Record<string, unknown>
}

export interface MediaResolutionOptions {
  /** The account's media, cached (`instagramMedia`). */
  media: MediaRead
  /** The project's content folder, where the post folders are. */
  contentDir: string
  /** The caption of a post, from its files, for the formats its permalink does not give. */
  captionOf?: (post: CalendarPost) => Promise<string | undefined>
  /** The profile's time zone, which gives a media its day. */
  timeZone?: string
  /** Writes the collector's follow list, with where it is for a problem; none without a connected queue. */
  follow?: { write: FollowWriter; path: string }
  /** Reads the collector's readings of a media, with where they are for a problem; none without a connected queue. */
  readings?: { read: ReadingsReader; path: (mediaId: string) => string }
}

type Verdict = { ok: true; entry: InsightsEntry } | { ok: false; reason: string }

interface Lookup {
  media: InstagramMedia[]
  /** The post's caption, for a format its permalink does not give. */
  caption?: string
  timeZone?: string
}

/** The media of the account for one format kind of the record, verified. */
export function resolveMedia(publication: Publication, post: Pick<CalendarPost, 'date' | 'kind'>, { media, caption, timeZone }: Lookup): Verdict {
  const { kind } = post
  const code = parsePermalink(publication.url)?.shortcode
  const found = media.filter((item) => code !== undefined && parsePermalink(item.permalink)?.shortcode === code)
  if (found.length === 0) return { ok: false, reason: `no media of the connected account at ${publication.url}` }
  if (found.length > 1) return { ok: false, reason: `${found.length} media match ${publication.url}: the ${kind} is not guessed` }
  const linked = formatOf(found[0])
  if (linked === kind || linked === undefined || !publication.formats.includes(linked)) return verified(publication, kind, found[0])
  // Another format of the same post: its own media, by day and caption.
  const others = datedMedia(media, timeZone).filter((entry) => entry.item !== found[0] && publishedElsewhere(post, caption, entry))
  if (others.length === 0) return { ok: false, reason: `no ${kind} of the connected account on ${post.date} with the caption of the post` }
  if (others.length > 1) return { ok: false, reason: `${others.length} ${kind}s of ${post.date} carry the caption of the post: the ${kind} is not guessed` }
  return verified(publication, kind, others[0].item)
}

function verified(publication: Publication, kind: Format, item: InstagramMedia): Verdict {
  const where = item.permalink ?? publication.url
  if (item.username?.toLowerCase() !== publication.account.toLowerCase()) {
    return { ok: false, reason: `the media at ${where} is published by @${item.username ?? 'an unknown account'}, not @${publication.account}` }
  }
  const format = formatOf(item)
  if (format !== kind) return { ok: false, reason: `the media at ${where} is ${format ? `a ${format}` : 'of another kind'}, not a ${kind}` }
  const hook = firstCaptionLine(item.caption)
  return {
    ok: true,
    entry: { id: item.id, permalink: item.permalink!, published: toIso(item.timestamp), ...(hook !== undefined && { hook }), readings: {} },
  }
}

/** Add the calendar's unresolved publications to its Needs attention list, and keep the resolved ones. */
export function withMediaResolution(source: CalendarSource, options: MediaResolutionOptions): CalendarSource {
  let last: Promise<unknown> = Promise.resolve()
  // Two loads at once never write the same insights.json together.
  const serially = <T>(work: () => Promise<T>): Promise<T> => {
    const run = last.then(work, work)
    last = run.catch(() => undefined)
    return run
  }

  return async () => {
    const data = await source()
    const media = await options.media()
    if (!Array.isArray(media)) return data
    const recorded = new Map<string, CalendarPost[]>()
    for (const post of data.posts) {
      if (post.dateSource !== 'publication') continue
      recorded.set(post.cf, [...(recorded.get(post.cf) ?? []), post])
    }
    const { items, problems } = await serially(async () => {
      const found: AttentionItem[] = []
      const followed: FollowedPost[] = []
      const problems: CalendarProblem[] = []
      for (const [cf, posts] of recorded) {
        const resolved = await resolvePost(join(options.contentDir, cf), cf, posts, media, options)
        found.push(...resolved.items)
        problems.push(...resolved.problems)
        followed.push(...followedEntries(cf, resolved.insights))
      }
      if (options.follow) {
        try {
          await options.follow.write(followed)
        } catch (error) {
          problems.push({ source: 'analytics', path: options.follow.path, message: `the follow list of the Insights collector was not written: ${(error as Error).message}` })
        }
      }
      return { items: found, problems }
    })
    if (items.length === 0 && problems.length === 0) return data
    return {
      ...data,
      ...(items.length > 0 && { attention: [...(data.attention ?? []), ...items] }),
      ...(problems.length > 0 && { problems: [...(data.problems ?? []), ...problems] }),
    }
  }
}

/** The post's Needs attention items and problems, and its `insights.json` as it is after this step (`{}` when it cannot be read). */
async function resolvePost(
  folder: string,
  cf: string,
  posts: CalendarPost[],
  media: InstagramMedia[],
  options: MediaResolutionOptions,
): Promise<{ items: AttentionItem[]; problems: CalendarProblem[]; insights: Record<string, unknown> }> {
  const parsed = parsePublication(await readJson(join(folder, 'publication.json')))
  if (!parsed.ok) return { items: [], problems: [], insights: {} }
  const path = `${cf}/${INSIGHTS_FILE}`
  const flag = (post: CalendarPost, reason: string): AttentionItem => ({
    kind: 'media-unresolved',
    post: post.id,
    date: post.date,
    path,
    message: `${reason}: its Insights cannot be read; nothing was changed`,
  })

  const text = await readText(join(folder, INSIGHTS_FILE))
  let insights: Record<string, unknown> = {}
  if (text !== undefined) {
    try {
      insights = JSON.parse(text)
    } catch {
      return { items: posts.map((post) => flag(post, `${INSIGHTS_FILE} is not valid JSON`)), problems: [], insights: {} }
    }
    if (!isObject(insights)) return { items: posts.map((post) => flag(post, `${INSIGHTS_FILE} is not an object`)), problems: [], insights: {} }
  }

  // Read only for a post of several formats: the other formats are found by their caption.
  const caption = posts.length > 1 && options.captionOf ? await options.captionOf(posts[0]).catch(() => undefined) : undefined
  const items: AttentionItem[] = []
  let changed = false
  let next: Record<string, unknown> = { ...insights }
  for (const post of posts) {
    const verdict = resolveMedia(parsed.publication, post, { media, caption, timeZone: options.timeZone })
    if (!verdict.ok) {
      items.push(flag(post, verdict.reason))
      continue
    }
    const existing = insights[post.kind]
    if (existing === undefined) {
      next[post.kind] = verdict.entry
      changed = true
      continue
    }
    if (!isObject(existing)) {
      items.push(flag(post, `the ${post.kind} entry of ${INSIGHTS_FILE} is not an object`))
      continue
    }
    if (existing.id !== undefined && existing.id !== verdict.entry.id) {
      items.push(flag(post, `${INSIGHTS_FILE} names media ${String(existing.id)} for the ${post.kind}, Instagram has ${verdict.entry.id} at ${parsed.publication.url}`))
      continue
    }
    // Only the fields the entry lacks: its readings and every value it holds stay.
    const missing = Object.entries(verdict.entry).filter(([field]) => !(field in existing))
    if (missing.length === 0) continue
    next[post.kind] = { ...existing, ...Object.fromEntries(missing) }
    changed = true
  }
  const problems: CalendarProblem[] = []
  if (options.readings) {
    const merged = await mergeCollectedReadings(next, options.readings.read)
    next = merged.insights
    changed ||= merged.changed
    for (const { id, message } of merged.refused) problems.push({ source: 'analytics', path: options.readings.path(id), message: `${path}: ${message}` })
  }
  if (changed) {
    const draft = join(folder, `.${INSIGHTS_FILE}.tmp`)
    await writeFile(draft, `${JSON.stringify(next, null, 2)}\n`)
    await rename(draft, join(folder, INSIGHTS_FILE))
  }
  return { items, problems, insights: next }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
