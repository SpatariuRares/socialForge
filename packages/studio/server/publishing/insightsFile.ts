/**
 * A post's `insights.json` (contracts/insights), as the calendar's Insights
 * steps read and write it: media resolution (`mediaResolution.ts`), the
 * collected readings (`collectedReadings.ts`) and the follow list
 * (`followList.ts`). A write is atomic (a draft renamed over the file), and
 * the updates of one file run one at a time, whichever step or load makes
 * them, so none is lost.
 */
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isObject } from '../../../../contracts/analytics/follow'
import type { CalendarData, CalendarPost } from '../../shared/calendar'
import { readText } from '../fs'

export const INSIGHTS_FILE = 'insights.json'

/** The content of `insights.json` in `folder`: `{}` when there is none, or why it cannot be used. */
export type InsightsRead = { ok: true; insights: Record<string, unknown> } | { ok: false; reason: string }

export async function readInsights(folder: string): Promise<InsightsRead> {
  const text = await readText(join(folder, INSIGHTS_FILE))
  if (text === undefined) return { ok: true, insights: {} }
  let insights: unknown
  try {
    insights = JSON.parse(text)
  } catch {
    return { ok: false, reason: `${INSIGHTS_FILE} is not valid JSON` }
  }
  return isObject(insights) ? { ok: true, insights } : { ok: false, reason: `${INSIGHTS_FILE} is not an object` }
}

const lanes = new Map<string, Promise<unknown>>()

/** Run `work` on the `insights.json` of `folder` once every earlier update of that file is done. */
export function updatingInsights<T>(folder: string, work: () => Promise<T>): Promise<T> {
  const before = lanes.get(folder) ?? Promise.resolve()
  const run = before.then(work, work)
  const settled = run.catch(() => undefined)
  lanes.set(folder, settled)
  void settled.then(() => {
    if (lanes.get(folder) === settled) lanes.delete(folder)
  })
  return run
}

export async function writeInsights(folder: string, insights: Record<string, unknown>): Promise<void> {
  const draft = join(folder, `.${INSIGHTS_FILE}.tmp`)
  await writeFile(draft, `${JSON.stringify(insights, null, 2)}\n`)
  await rename(draft, join(folder, INSIGHTS_FILE))
}

/** The recorded posts of the calendar (placed by their `publication.json`), by post folder: one post per format. */
export function recordedPosts(data: CalendarData): Map<string, CalendarPost[]> {
  const recorded = new Map<string, CalendarPost[]>()
  for (const post of data.posts) {
    if (post.dateSource !== 'publication') continue
    recorded.set(post.cf, [...(recorded.get(post.cf) ?? []), post])
  }
  return recorded
}

/** The post folders media resolution flagged in Needs attention on this load: their `insights.json` is left untouched. */
export function flaggedPosts(data: CalendarData): Set<string> {
  const suffix = `/${INSIGHTS_FILE}`
  const flagged = new Set<string>()
  for (const item of data.attention ?? []) if (item.kind === 'media-unresolved' && item.path?.endsWith(suffix)) flagged.add(item.path.slice(0, -suffix.length))
  return flagged
}
