/**
 * The link from an idea to its posts: the `reelforge` field of the idea's
 * note, one post id or a list of them (versions of one idea, `-v2`), and the
 * posts an idea can link, as Publishing lists them. Only reads: the link is
 * written by the routes through the vault writer, and no post folder is
 * ever created.
 */
import type { CalendarSource } from '../publishing/calendar'
import type { FrontmatterValue } from '../publishing/ideasFrontmatter'
import { contentId } from '../../shared/postIdentity'
import type { PostChoice } from '../../shared/ideaLake'

/** The frontmatter field that links an idea to its posts. */
export const POSTS_FIELD = 'reelforge'

/** The post ids `reelforge` names, in order, once each; a `[[wikilink]]` names the folder of its last segment. */
export function linkedPosts(value: FrontmatterValue | undefined): string[] {
  const values = value === undefined ? [] : typeof value === 'string' ? [value] : value
  return [...new Set(values.map(postId).filter((id) => id !== ''))]
}

function postId(link: string): string {
  const wikilink = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(link.trim())
  const target = wikilink ? wikilink[1] : link
  return target.trim().split('/').pop()!.replace(/\.md$/, '').trim()
}

/**
 * The posts of a profile an idea can link, from its Publishing calendar: the
 * post folders on the calendar (a post found only on Instagram, or a queue
 * item without a folder, has none), by date, then the candidates in their
 * rank. A post is listed once, by its id without the date.
 */
export function postChoices(loadCalendar: CalendarSource): () => Promise<PostChoice[]> {
  return async () => {
    const data = await loadCalendar()
    const choices = new Map<string, PostChoice>()
    const posts = data.posts.filter((post) => post.cf !== '' && !post.offPlan).sort((a, b) => a.date.localeCompare(b.date))
    for (const post of posts) {
      const id = contentId(post.cf)
      if (!choices.has(id)) choices.set(id, { id, name: post.name, date: post.date })
    }
    const candidates = data.candidatePool ?? (data.candidates ?? []).flatMap((day) => day.candidates)
    for (const candidate of candidates) {
      if (!choices.has(candidate.id)) choices.set(candidate.id, { id: candidate.id, name: candidate.name, candidate: true })
    }
    return [...choices.values()]
  }
}
