import { postJson, stringList } from '../components/api'

/** A day and a time as an ISO 8601 moment with this machine's offset on that day, undefined when either is not valid. */
export function localMoment(date: string, time: string): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return undefined
  const [year, month, day] = date.split('-').map(Number)
  const [hours, minutes] = time.split(':').map(Number)
  const offset = -new Date(year, month - 1, day, hours, minutes).getTimezoneOffset()
  if (offset === 0) return `${date}T${time}:00Z`
  const abs = Math.abs(offset)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date}T${time}:00${offset > 0 ? '+' : '-'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
}

export interface QueueMoveResult {
  moved: boolean
  problems: string[]
  warnings: string[]
}

/** Move a queued item to a new moment: the server runs the scheduling checks first, and refuses with their problems. */
export async function moveQueuedItem(item: string, at: string): Promise<QueueMoveResult> {
  const { ok, data } = await postJson('/api/schedule/move', { item, at })
  const problems = stringList(data.problems)
  return { moved: ok, problems: ok || problems.length > 0 ? problems : ['Could not move the item.'], warnings: stringList(data.warnings) }
}
