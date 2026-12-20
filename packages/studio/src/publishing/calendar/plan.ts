import { postJson } from '../components/api'

type Status = 'draft' | 'approved'
export interface PlanResult {
  id: string
  date?: string
  readiness: Status
}

/** A date changes the post's folder ID. Always follow the identity returned by Studio. */
export async function savePlan(
  item: { id: string; date?: string; current: Status },
  change: { date: string } | { readiness: Status },
): Promise<PlanResult> {
  const identity = item.date ? { post: item.id, from: item.date } : { candidate: item.id }
  const { ok, data } = await postJson('/api/plan', { ...identity, current: item.current, ...change })
  if (!ok) throw new Error(typeof data.error === 'string' ? data.error : 'Could not save this change.')
  if (typeof data.id !== 'string' || (data.readiness !== 'draft' && data.readiness !== 'approved')) {
    throw new Error('The server returned an invalid planning result.')
  }
  return { id: data.id, date: typeof data.date === 'string' ? data.date : undefined, readiness: data.readiness }
}
