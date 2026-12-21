import { join } from 'node:path'
import { readJson } from '../fs'

/** Optional metadata introduced by ReelForge 0.14, independent of media and dates. */
export async function handoffSeries(folder: string): Promise<string | undefined> {
  const handoff = (await readJson(join(folder, 'handoff.json'))) as { series?: unknown } | undefined
  const series = handoff?.series
  return typeof series === 'string' && series.trim() ? series.trim() : undefined
}

/** `reel.cover_ms` of ReelForge's `handoff.json` in the reel's folder, when it is a moment. */
export async function coverMoment(folder: string): Promise<number | undefined> {
  const handoff = (await readJson(join(folder, 'handoff.json'))) as { reel?: { cover_ms?: unknown } } | undefined
  const value = handoff?.reel?.cover_ms
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}
