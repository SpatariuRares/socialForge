import { postJson, stringList } from '../components/api'

export interface QueueMoveResult {
  moved: boolean
  problems: string[]
  warnings: string[]
}

/**
 * Move a queued item to a day, at a time or, without one, at the time it is
 * queued at. The server writes the moment with the profile time zone's offset
 * on that day and runs the scheduling checks first, refusing with their problems.
 */
export async function moveQueuedItem(item: string, slot: { day: string; time?: string }): Promise<QueueMoveResult> {
  const { ok, data } = await postJson('/api/schedule/move', { item, day: slot.day, ...(slot.time !== undefined && { time: slot.time }) })
  const problems = stringList(data.problems)
  return { moved: ok, problems: ok || problems.length > 0 ? problems : ['Could not move the item.'], warnings: stringList(data.warnings) }
}
