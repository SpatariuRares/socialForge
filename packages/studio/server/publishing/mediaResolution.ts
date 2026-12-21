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
 * record's `account`, of the format. The verified media are kept beside the
 * post in `insights.json`, the ReelForge inbound insights contract: one entry
 * per format kind with `id`, `permalink`, `published` (the media's time, ISO
 * 8601 with offset), `hook` (the caption's first line, when it has one) and
 * `readings` (`{}` before the first reading). An existing entry is never
 * overwritten: only its missing fields are added.
 *
 * A post is written whole or not at all: when any of its formats has no
 * match, more than one candidate, another account or another format, or an
 * existing entry names another media or another publication time, no file of
 * the post changes, and each such format becomes a Needs attention item
 * (`media-unresolved`) with the reason. The later Insights steps leave a
 * flagged post untouched too (`flaggedPosts`). It runs on every load of the
 * calendar, after the media were read (`withInstagram`), with the same cached
 * media and no token of its own: when they cannot be read, nothing is
 * resolved.
 */
import { join } from 'node:path'
import { isObject } from '../../../../contracts/analytics/follow'
import type { AttentionItem, CalendarPost, Format } from '../../shared/calendar'
import { readJson } from '../fs'
import type { CalendarSource } from './calendar'
import { INSIGHTS_FILE, readInsights, recordedPosts, updatingInsights, writeInsights } from './insightsFile'
import { parsePermalink } from './permalink'
import { parsePublication, type Publication } from './publication'
import { datedMedia, firstCaptionLine, formatOf, publishedElsewhere, toIso, type InstagramMedia, type MediaRead } from './sources/instagram'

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
  return async () => {
    const data = await source()
    const media = await options.media()
    if (!Array.isArray(media)) return data
    const items: AttentionItem[] = []
    for (const [postPath, posts] of recordedPosts(data)) {
      const folder = join(options.contentDir, postPath)
      items.push(...(await updatingInsights(folder, () => resolvePost(folder, postPath, posts, media, options))))
    }
    return items.length === 0 ? data : { ...data, attention: [...(data.attention ?? []), ...items] }
  }
}

/** The post's Needs attention items; its `insights.json` is written only when every format resolves. */
async function resolvePost(folder: string, postPath: string, posts: CalendarPost[], media: InstagramMedia[], options: MediaResolutionOptions): Promise<AttentionItem[]> {
  const parsed = parsePublication(await readJson(join(folder, 'publication.json')))
  if (!parsed.ok) return []
  const flag = (post: CalendarPost, reason: string): AttentionItem => ({
    kind: 'media-unresolved',
    post: post.id,
    date: post.date,
    path: `${postPath}/${INSIGHTS_FILE}`,
    message: `${reason}: its Insights cannot be read; nothing was changed`,
  })

  const read = await readInsights(folder)
  if (!read.ok) return posts.map((post) => flag(post, read.reason))
  const { insights } = read

  // Read only for a post of several formats: the other formats are found by their caption.
  const caption = posts.length > 1 && options.captionOf ? await options.captionOf(posts[0]).catch(() => undefined) : undefined
  const items: AttentionItem[] = []
  const next: Record<string, unknown> = { ...insights }
  let changed = false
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
    const conflict = entryConflict(post.kind, existing, verdict.entry, parsed.publication.url)
    if (conflict !== undefined) {
      items.push(flag(post, conflict))
      continue
    }
    // Only the fields the entry lacks: its readings and every value it holds stay.
    const missing = Object.entries(verdict.entry).filter(([field]) => !(field in (existing as Record<string, unknown>)))
    if (missing.length === 0) continue
    next[post.kind] = { ...(existing as Record<string, unknown>), ...Object.fromEntries(missing) }
    changed = true
  }
  // All formats resolve or none is written.
  if (changed && items.length === 0) await writeInsights(folder, next)
  return items
}

/** Why an existing entry cannot take the verified media, or undefined when it can. */
function entryConflict(kind: Format, existing: unknown, entry: InsightsEntry, url: string): string | undefined {
  if (!isObject(existing)) return `the ${kind} entry of ${INSIGHTS_FILE} is not an object`
  if (existing.id !== undefined && existing.id !== entry.id) return `${INSIGHTS_FILE} names media ${String(existing.id)} for the ${kind}, Instagram has ${entry.id} at ${url}`
  // The actual publication time is the media's: a hand-written one that disagrees is not trusted.
  if (existing.published !== undefined && !(typeof existing.published === 'string' && Date.parse(existing.published) === Date.parse(entry.published)))
    return `${INSIGHTS_FILE} has ${String(existing.published)} as the publication time of the ${kind}, Instagram has ${entry.published} at ${url}`
  return undefined
}
