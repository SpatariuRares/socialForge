import { postJson } from '../components/api'

type Status = 'draft' | 'approved'
export interface PlanResult {
  id: string
  date?: string
  readiness: Status
  /** The post left the calendar: it is a drafts candidate now, `id` its candidate id. */
  removed?: true
}

/** A date changes the post's folder ID, no date (`null`) takes it off the calendar. Always follow the identity returned by Studio. */
export async function savePlan(
  item: { id: string; date?: string; current: Status },
  change: { date: string | null } | { readiness: Status },
): Promise<PlanResult> {
  const identity = item.date ? { post: item.id, from: item.date } : { candidate: item.id }
  const { ok, data } = await postJson('/api/plan', { ...identity, current: item.current, ...change })
  if (!ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not save this change.')
  if (typeof data.id !== 'string' || (data.readiness !== 'draft' && data.readiness !== 'approved')) {
    throw new Error('The server returned an invalid planning result.')
  }
  if ('date' in change && change.date === null) return { id: data.id, readiness: data.readiness, removed: true }
  return { id: data.id, date: typeof data.date === 'string' ? data.date : undefined, readiness: data.readiness }
}
