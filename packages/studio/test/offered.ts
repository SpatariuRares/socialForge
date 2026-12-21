/**
 * Component fixtures as the server serves them: each post and candidate with
 * the offers `server/publishing/offers.ts` decides for the same snapshot the
 * component is mounted with.
 */
import type { CalendarData, CalendarPost, Candidate } from '../shared/calendar'
import { withOffers, type PlanTargets } from '../server/publishing/offers'
import type { EditTarget } from '../server/publishing/planning/targets'
import { calendarId } from '../shared/postIdentity'

/** What planning can change on a local post: its readiness always, its day (`move`), taking it off the calendar (`unplan`). */
export type Local = 'status' | 'move' | 'unplan'

export interface Served {
  scheduling?: { times: string[] }
  recording?: true
  /** Defaults to 2026-12-19, the today of most component tests. */
  today?: string
  /** The posts and candidates planning can change, by id. Without it planning is off. */
  local?: Record<string, Local[]>
}

const folder = { dir: '/planned', kind: 'reel' as const, label: 'planned' }

function target(id: string, state: string | undefined, date: string | undefined, local: Local[]): EditTarget {
  const move = local.includes('move') || local.includes('unplan')
  return {
    contentId: id, state: state === 'approved' ? 'approved' : 'draft', ...(date && { date }),
    ...(move && { delivery: { folder, name: id, target: folder, ...(local.includes('unplan') && { draft: folder }) } }),
  }
}

export function served(data: CalendarData, served: Served = {}): CalendarData {
  const local = served.local
  const plan: PlanTargets | undefined = local && {
    posts: new Map(data.posts.filter((post) => local[post.id]).map((post) => [post.id, target(post.id, post.readiness, post.date, local[post.id])])),
    pool: new Map((data.candidatePool ?? data.candidates?.flatMap((day) => day.candidates) ?? [])
      .filter((candidate) => local[candidate.id])
      .map((candidate) => [candidate.id, target(candidate.id, candidate.state, undefined, local[candidate.id])])),
  }
  const snapshot: CalendarData = { ...data, ...(served.scheduling && { scheduling: served.scheduling }), ...(served.recording && { recording: true }) }
  return withOffers(snapshot, { today: served.today ?? '2026-12-19', plan })
}

export function offered(posts: CalendarPost[], context: Served = {}): CalendarPost[] {
  return served({ posts }, context).posts
}

export function offeredPost(post: CalendarPost, context: Served = {}): CalendarPost {
  return offered([post], context)[0]
}

export function offeredCandidate(candidate: Candidate, local: Local[] = ['move']): Candidate {
  return served({ posts: [], candidatePool: [candidate] }, { local: { [candidate.id]: local } }).candidatePool![0]
}

/** The planning offers of one local post, for PlanControls on its own. */
export function localOffers(current: 'draft' | 'approved', local: Local[], date = '2026-12-20') {
  const post: CalendarPost = { id: calendarId('local', 'reel'), cf: 'planned/local', name: 'Local', kind: 'reel', date, state: 'planned', readiness: current }
  return offeredPost(post, { local: { [post.id]: local } }).offers
}
