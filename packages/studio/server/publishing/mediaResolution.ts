/**
 * Resolve each recorded publication (`publication.json`, by Studio, the
 * queue or a post published elsewhere) to the Instagram media of the
 * profile's account, so its Insights can be read later even when Studio never
 * queued it.
 *
 * For each format kind of the record, the media at its permalink (same
 * shortcode) is verified: published by the record's `account`, of the same
 * format. A verified media is kept beside the post in `insights.json`, the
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
 */
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { AttentionItem, CalendarPost, Format } from '../../shared/calendar'
import { readJson, readText } from '../fs'
import type { CalendarSource } from './calendar'
import { parsePermalink } from './permalink'
import { parsePublication, type Publication } from './publication'
import { firstCaptionLine, formatOf, toIso, type InstagramMedia, type MediaRead } from './sources/instagram'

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
}

type Verdict = { ok: true; entry: InsightsEntry } | { ok: false; reason: string }

/** The media of the account at the record's permalink for one format kind, verified. */
export function resolveMedia(publication: Publication, kind: Format, media: InstagramMedia[]): Verdict {
  const code = parsePermalink(publication.url)?.shortcode
  const found = media.filter((item) => code !== undefined && parsePermalink(item.permalink)?.shortcode === code)
  if (found.length === 0) return { ok: false, reason: `no media of the connected account at ${publication.url}` }
  if (found.length > 1) return { ok: false, reason: `${found.length} media match ${publication.url}: the ${kind} is not guessed` }
  const [item] = found
  if (item.username?.toLowerCase() !== publication.account.toLowerCase()) {
    return { ok: false, reason: `the media at ${publication.url} is published by @${item.username ?? 'an unknown account'}, not @${publication.account}` }
  }
  const format = formatOf(item)
  if (format !== kind) return { ok: false, reason: `the media at ${publication.url} is ${format ? `a ${format}` : 'of another kind'}, not a ${kind}` }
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
    const items = await serially(async () => {
      const found: AttentionItem[] = []
      for (const [cf, posts] of recorded) found.push(...(await resolvePost(join(options.contentDir, cf), cf, posts, media)))
      return found
    })
    if (items.length === 0) return data
    return { ...data, attention: [...(data.attention ?? []), ...items] }
  }
}

async function resolvePost(folder: string, cf: string, posts: CalendarPost[], media: InstagramMedia[]): Promise<AttentionItem[]> {
  const parsed = parsePublication(await readJson(join(folder, 'publication.json')))
  if (!parsed.ok) return []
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
      return posts.map((post) => flag(post, `${INSIGHTS_FILE} is not valid JSON`))
    }
    if (!isObject(insights)) return posts.map((post) => flag(post, `${INSIGHTS_FILE} is not an object`))
  }

  const items: AttentionItem[] = []
  let changed = false
  const next: Record<string, unknown> = { ...insights }
  for (const post of posts) {
    const verdict = resolveMedia(parsed.publication, post.kind, media)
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
  if (changed) {
    const draft = join(folder, `.${INSIGHTS_FILE}.tmp`)
    await writeFile(draft, `${JSON.stringify(next, null, 2)}\n`)
    await rename(draft, join(folder, INSIGHTS_FILE))
  }
  return items
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
