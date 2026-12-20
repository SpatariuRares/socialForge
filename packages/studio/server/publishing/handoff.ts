import { join } from 'node:path'
import { readJson } from '../fs'

/** `reel.cover_ms` of ReelForge's `handoff.json` in the reel's folder, when it is a moment. */
export async function coverMoment(folder: string): Promise<number | undefined> {
  const handoff = (await readJson(join(folder, 'handoff.json'))) as { reel?: { cover_ms?: unknown } } | undefined
  const value = handoff?.reel?.cover_ms
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined
}
