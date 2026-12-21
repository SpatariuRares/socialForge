import { join } from 'node:path'
import type { CalendarPost, Readiness } from '../../../shared/calendar'
import { samePost } from '../../../shared/postIdentity'
import type { CalendarSource } from '../calendar'
import { listPostIds, type PostState, type ProjectConfig } from '../project'

/** The content states, strongest first: a post found in several takes the first. */
const STATES: [PostState, Readiness][] = [
  ['published', 'published'],
  ['approved', 'approved'],
  ['drafts', 'draft'],
]

/**
 * Wrap a calendar source so each post carries the readiness of its content
 * post: the state folder (drafts, approved, published) holding a folder that
 * is the same post as the post's `cf` or one of its `alsoIn` folders (see
 * `samePost`). Only reads folder names.
 */
export function withReadiness(source: CalendarSource, project: ProjectConfig): CalendarSource {
  return async () => {
    const data = await source()
    const content: { folder: string; readiness: Readiness }[] = []
    for (const [state, readiness] of STATES) {
      const stateFolder = project.states?.[state] ?? state
      for (const id of await listPostIds(join(project.contentDir, stateFolder))) content.push({ folder: id, readiness })
    }
    return { ...data, posts: data.posts.map((post) => withPostReadiness(post, content)) }
  }
}

function withPostReadiness(post: CalendarPost, content: { folder: string; readiness: Readiness }[]): CalendarPost {
  const cfs = [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)]
  const match = content.find(({ folder }) => cfs.some((cf) => samePost(cf, folder)))
  return match ? { ...post, readiness: match.readiness } : post
}
