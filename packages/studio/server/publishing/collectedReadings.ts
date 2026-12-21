/**
 * The readings the analytics collector stored, `analytics/readings/<media
 * id>.json` in the profile's private bucket (contracts/analytics), brought
 * into the post's `insights.json` (contracts/insights) by format and
 * checkpoint.
 *
 * A reading is copied as it is under `<format>.readings.<day>` of the entry
 * that names the same media. A day the entry already has is never replaced:
 * a reading written by hand stays, and a second merge changes nothing. A
 * readings file that is refused, names another media or format, or an entry
 * whose `readings` is not an object, changes nothing and is reported, so the
 * file stays readable by `forge-analytics report` (`loadInsights`).
 */
import { FOLLOW_FORMATS, isMediaId } from '../../../../contracts/analytics/follow'
import { readingsKey, readReadings } from '../../../../contracts/analytics/readings'
import { r2Client } from './scheduling/r2Client'
import type { R2Config, R2StoreOptions } from './scheduling/r2Store'

/** The text of a media's readings file, undefined when the collector has none; throws, free of credentials, when it cannot be read. */
export type ReadingsReader = (mediaId: string) => Promise<string | undefined>

/** Where a media's readings file is, as a problem of the calendar names it. */
export const readingsPath = (config: R2Config, mediaId: string) => `${config.privateBucket}/${readingsKey(mediaId)}`

export function r2ReadingsReader(config: R2Config, options: R2StoreOptions = {}): ReadingsReader {
  const r2 = r2Client(config, options)
  return async (mediaId) => (await r2.get('private', readingsKey(mediaId)))?.text
}

export interface MergeOutcome {
  insights: Record<string, unknown>
  changed: boolean
  /** Why a media's readings were not merged, by media id. */
  refused: { id: string; message: string }[]
}

/** The `insights.json` content with the collected readings of its followed entries added. */
export async function mergeCollectedReadings(insights: Record<string, unknown>, read: ReadingsReader): Promise<MergeOutcome> {
  const next = { ...insights }
  const refused: MergeOutcome['refused'] = []
  let changed = false
  for (const format of FOLLOW_FORMATS) {
    const entry = insights[format]
    if (!isObject(entry) || !isMediaId(entry.id)) continue
    const id = entry.id
    let text: string | undefined
    try {
      text = await read(id)
    } catch (error) {
      refused.push({ id, message: `the collected readings of the ${format} were not read: ${(error as Error).message}` })
      continue
    }
    if (text === undefined) continue
    const parsed = readReadings(text)
    if (!parsed.ok) {
      refused.push({ id, message: `the collected readings of the ${format} are refused (${parsed.reason}): insights.json was not changed` })
      continue
    }
    const { file } = parsed
    if (file.id !== id || file.format !== format) {
      refused.push({ id, message: `the collected readings name the ${file.format} ${file.id}, not the ${format} ${id}: insights.json was not changed` })
      continue
    }
    const readings = entry.readings === undefined ? {} : entry.readings
    if (!isObject(readings)) {
      refused.push({ id, message: `the ${format} entry of insights.json has \`readings\` that is not an object: the collected readings were not added` })
      continue
    }
    const added = Object.entries(file.readings).filter(([day]) => !(day in readings))
    if (added.length === 0) continue
    next[format] = { ...entry, readings: { ...readings, ...Object.fromEntries(added) } }
    changed = true
  }
  return { insights: next, changed, refused }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
