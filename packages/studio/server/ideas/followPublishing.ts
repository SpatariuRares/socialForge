/**
 * The Idea Lake follows Publishing: the one place that knows how an idea's
 * stage follows the state of its linked posts (`reelforge`, `postLinks.ts`).
 *
 * - A linked post Queued (or Failed while it is still in the queue) means the
 *   idea is Programmato; Published or Published elsewhere means Pubblicato,
 *   even after a failed round. A Failed post pulled back out of the queue
 *   does not hold its idea at Programmato. With
 *   several linked posts, the most advanced one counts.
 * - The idea moves there only from an earlier stage of the flow (Idea up to
 *   Da girare, or Programmato for a published post), through
 *   `applyStageChange`, so whatever a transition does to the vault happens here
 *   too, and through the vault writer with the note's version: a note changed
 *   meanwhile is skipped and tried again at the next load. `updated` is set to
 *   the profile's today. A second run finds nothing to move.
 * - A stage that disagrees with its posts (Pubblicato while the post is only
 *   Ready, On hold or Discarded while it is Queued, Programmato while no post
 *   is queued) is never changed: it becomes a Needs attention item, as do the
 *   idea notes the reader cannot read.
 *
 * It runs on the calendar a profile's Publishing serves (`withIdeasFollowing`,
 * `server/app.ts`), so every load of the calendar, after Publish or a round of
 * the publisher, moves the ideas; the Idea Lake's list runs the same load
 * first.
 */
import type { AttentionItem, CalendarData, CalendarPost } from '../../shared/calendar'
import { IDEA_STAGES, stageLabel, type IdeaStage } from '../../shared/ideaStages'
import { contentId } from '../../shared/postIdentity'
import { POST_STATE_NAMES, postState } from '../../shared/postStates'
import type { CalendarSource } from '../publishing/calendar'
import { readIdea, readIdeasSource } from '../publishing/ideaNotes'
import type { IdeaLakePaths } from '../../shared/setup'
import { applyStageChange } from './applyStageChange'
import type { NoteContext } from './noteSave'
import { linkedPosts, POSTS_FIELD } from './postLinks'
import type { VaultWriter } from './vaultWriter'

export interface IdeasFollowing {
  /** The ideas folder of the profile. */
  folder: string
  writer: VaultWriter
  /** The profile's today, written in `updated`. */
  today: () => string
  /**
   * The profile's Idea Lake paths: the vault root and the scripts folders an
   * idea's script note moves to. Without them, only the ideas folder: an idea
   * with a script note cannot move and is reported.
   */
  paths?: IdeaLakePaths
}

/** The stages of the flow, in order: an idea moves only forward along them. */
const FLOW: IdeaStage[] = IDEA_STAGES.slice(0, 6).map((stage) => stage.value)

/**
 * How far a post has gone, as the stage its idea follows it to; none while it
 * is not in the queue. Published, or Published elsewhere, wins over Failed; a
 * Failed post counts as queued only while it is still in the queue.
 */
function stageOfPost(post: CalendarPost): IdeaStage | undefined {
  if (post.state === 'published' || post.readiness === 'published' || post.publishedElsewhere || post.offPlan) return 'Pubblicato'
  if (post.state === 'queued') return 'Programmato'
  return undefined
}

/** The calendar of `source`, after the ideas followed it, with their Needs attention items. */
export function withIdeasFollowing(source: CalendarSource, following: IdeasFollowing | undefined): CalendarSource {
  if (!following) return source
  return async () => {
    const data = await source()
    // An ideas folder that cannot be read (gone, a single file) is the Idea Lake's to say: the calendar is served as it is.
    const items = await followPublishing(data, following).catch(() => [])
    return items.length > 0 ? { ...data, attention: [...(data.attention ?? []), ...items] } : data
  }
}

/** Moves the ideas that follow the posts of `data`; what needs attention. */
export async function followPublishing(data: CalendarData, { folder, writer, today, paths }: IdeasFollowing): Promise<AttentionItem[]> {
  const read = await readIdeasSource(folder)
  const byId = new Map<string, CalendarPost[]>()
  for (const post of data.posts) {
    if (post.cf === '') continue
    const id = contentId(post.cf)
    byId.set(id, [...(byId.get(id) ?? []), post])
  }

  const unreadable: AttentionItem[] = read.problems.map(({ path, reason }) => ({
    kind: 'idea-unreadable',
    path,
    message: `Studio cannot read this idea note: ${reason}`,
  }))
  const disagreeing: AttentionItem[] = []
  for (const listed of read.ideas) {
    const posts = linkedPosts(listed.fields[POSTS_FIELD]).flatMap((id) => byId.get(id) ?? [])
    if (posts.length === 0) continue
    const lead = mostAdvanced(posts)
    const target = stageOfPost(lead)
    const at = listed.stage
    if (at === target) continue
    const earlier = target !== undefined && FLOW.includes(at) && FLOW.indexOf(at) < FLOW.indexOf(target)
    if (earlier) {
      const failed = await move(listed.path, target, lead, { writer, today, paths: { ...paths, ideas: folder } })
      if (failed) disagreeing.push({ kind: 'idea-stage', path: listed.path, message: failed })
      continue
    }
    // Before the queue, only Programmato and Pubblicato disagree with a post.
    if (target === undefined && at !== 'Programmato' && at !== 'Pubblicato') continue
    disagreeing.push({
      kind: 'idea-stage',
      path: listed.path,
      message: `the idea is ${stageLabel(at)}, but its post "${lead.name}" is ${POST_STATE_NAMES[postState(lead)]}: Studio leaves the stage as it is, change it in the Idea Lake if it is wrong`,
    })
  }
  return [...unreadable, ...disagreeing]
}

/** The post that has gone furthest: published, then in the queue, then the first. */
function mostAdvanced(posts: CalendarPost[]): CalendarPost {
  const rank = (post: CalendarPost) => FLOW.indexOf(stageOfPost(post) ?? 'Idea')
  return posts.reduce((best, post) => (rank(post) > rank(best) ? post : best))
}

/**
 * Moves the idea at `path` to `to`, as a stage change by hand would
 * (`applyStageChange`), from the note as the writer reads it now. Nothing is
 * written when the note changed meanwhile (the next load tries again) or is
 * no longer at an earlier stage; the reason, when the change cannot happen.
 */
async function move(path: string, to: IdeaStage, lead: CalendarPost, context: NoteContext): Promise<string | undefined> {
  const note = await context.writer.read(path)
  const idea = note && readIdea(path, note.markdown)
  if (!note || !idea || !FLOW.includes(idea.stage) || FLOW.indexOf(idea.stage) >= FLOW.indexOf(to)) return undefined
  const saved = await applyStageChange(context, note, idea, to)
  if (saved.ok || saved.refusal.code === 'changed-outside-studio' || saved.refusal.code === 'not-found') return undefined
  return `its post "${lead.name}" is ${POST_STATE_NAMES[postState(lead)]}, but the idea cannot move to ${stageLabel(to)}: ${saved.refusal.error}`
}
