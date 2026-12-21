import type { AttentionItem, CalendarPost, SameThemeConflict, SameThemePair, ThemeHistory } from '../../../shared/calendar'
import type { CalendarSource } from '../calendar'
import { postFolder, undatedId } from '../../../shared/postIdentity'
import { readIdeas } from '../ideasFolder'
import { localToday } from './days'

export interface SameThemeConfig {
  /** The ideas source that gives posts their themes: a Markdown file or a folder of notes. */
  ideasFile: string
  /** Themes to leave out, compared without case. */
  ignore?: string[]
  /** Posts sharing a theme fewer than this many days apart are flagged. */
  days: number
  /** Today's ISO date, read on every load. Defaults to this machine's date. */
  today?: () => string
}

const DAY_MS = 24 * 60 * 60 * 1000

function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS)
}

/**
 * The same-theme signal: every pair of posts that share a theme and are
 * fewer than `days` days apart. Works on whatever posts the calendar holds,
 * from any source. A post without themes raises no flag, and the formats of
 * one post folder are never paired with each other.
 */
export function sameThemePairs(posts: CalendarPost[], days: number): SameThemePair[] {
  const themed = posts
    .filter((post) => post.themes && post.themes.length > 0)
    .map((post) => ({ post, day: dayNumber(post.date) }))
    .sort((a, b) => a.day - b.day)

  const pairs: SameThemePair[] = []
  for (let i = 0; i < themed.length; i++) {
    for (let j = i + 1; j < themed.length; j++) {
      const gap = themed[j].day - themed[i].day
      if (gap >= days) break
      const [first, second] = [themed[i].post, themed[j].post]
      if (first.cf === second.cf) continue
      for (const theme of first.themes!) {
        if (second.themes!.includes(theme)) pairs.push({ theme, posts: [first.id, second.id], days: gap })
      }
    }
  }
  return pairs
}

/**
 * The posts of `posts` that share one of `themes` and are fewer than `days`
 * days from `date` (the same window as `sameThemePairs`), by date then id,
 * one per post folder and theme.
 */
export function sameThemeNear(themes: string[], date: string, posts: CalendarPost[], days: number): SameThemeConflict[] {
  const day = dayNumber(date)
  const seen = new Set<string>()
  return [...posts]
    .filter((post) => post.themes && Math.abs(dayNumber(post.date) - day) < days)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .flatMap((post) =>
      themes
        .filter((theme) => post.themes!.includes(theme))
        .filter((theme) => {
          const key = `${post.cf}\n${theme}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        .map((theme) => ({ theme, post: post.id, name: post.name, date: post.date })),
    )
}

/**
 * For each theme of `post`, the other posts that have it, by date then id;
 * the formats of the post's own folder are left out, and so are themes no
 * other post has.
 */
export function themeHistory(post: CalendarPost, posts: CalendarPost[]): ThemeHistory[] {
  const others = posts
    .filter((other) => other.cf !== post.cf && other.themes)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
  return (post.themes ?? [])
    .map((theme) => ({
      theme,
      posts: others
        .filter((other) => other.themes!.includes(theme))
        .map(({ id, name, kind, date, state }) => ({ id, name, kind, date, state })),
    }))
    .filter((history) => history.posts.length > 0)
}

/**
 * The themes of a post: those linked to its folder name, and, for a dated
 * folder `YYYY-MM-DD-<id>`, those linked to `<id>`.
 */
function themesOf(post: CalendarPost, ideas: Map<string, string[]>): string[] {
  return themesOfFolder(postFolder(post.cf), ideas)
}

/**
 * The themes the ideas source gives a post folder name (an undated folder or
 * a candidate's id): those linked to it, and, for `YYYY-MM-DD-<id>`, those
 * linked to `<id>`.
 */
export function themesOfFolder(folder: string, ideas: Map<string, string[]>): string[] {
  const id = undatedId(folder)
  const names = id === undefined ? [folder] : [folder, id]
  return [...new Set(names.flatMap((name) => ideas.get(name) ?? []))]
}

/**
 * The posts from today to the end of the horizon (`signals.horizonEnd`) that
 * have no theme, as `no-theme` attention items, one per post folder, by date.
 * Without them, "no same-theme pair" could be read as "every post checked".
 */
export function postsWithoutTheme(posts: CalendarPost[], today: string, horizonEnd: string | undefined): AttentionItem[] {
  if (horizonEnd === undefined) return []
  const seen = new Set<string>()
  return [...posts]
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    .filter((post) => post.date >= today && post.date <= horizonEnd && !post.themes)
    .filter((post) => {
      if (seen.has(post.cf)) return false
      seen.add(post.cf)
      return true
    })
    .map((post) => ({ kind: 'no-theme' as const, post: post.id, date: post.date, message: 'no theme in the ideas source' }))
}

/**
 * Wraps a calendar source that already carries the planning signals (see
 * `withSignals`): reads the ideas source on every load, gives each post its
 * themes and their history (`themeHistory`) and adds the same-theme pairs to `signals.sameTheme`,
 * and the posts of the horizon without a theme to `attention` (`postsWithoutTheme`). When the ideas
 * file cannot be read the posts are served without themes and a warning is
 * logged.
 */
export function withSameThemeSignal(source: CalendarSource, config: SameThemeConfig): CalendarSource {
  return async () => {
    const calendar = await source()
    if (!calendar.signals) throw new Error('withSameThemeSignal must wrap a source with signals (withSignals)')
    let ideas = new Map<string, string[]>()
    let read = true
    try {
      ideas = await readIdeas(config.ideasFile, { ignore: config.ignore })
    } catch (error) {
      read = false
      console.warn(`Studio: cannot read the ideas file ${config.ideasFile}: ${(error as Error).message}`)
    }
    const themed = calendar.posts.map((post) => {
      const themes = themesOf(post, ideas)
      return themes.length > 0 ? { ...post, themes } : post
    })
    const posts = themed.map((post) => {
      const history = themeHistory(post, themed)
      return history.length > 0 ? { ...post, themeHistory: history } : post
    })
    const today = (config.today ?? (() => localToday()))()
    // An unreadable ideas source says nothing about which posts lack a theme.
    const untagged = read ? postsWithoutTheme(posts, today, calendar.signals.horizonEnd) : []
    return {
      ...calendar,
      posts,
      signals: { ...calendar.signals, sameTheme: sameThemePairs(posts, config.days) },
      ...((calendar.attention || untagged.length > 0) && { attention: [...(calendar.attention ?? []), ...untagged] }),
    }
  }
}
