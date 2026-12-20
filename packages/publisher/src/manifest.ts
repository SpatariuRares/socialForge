// Reads manifest.json as contracts/queue/schema/manifest.schema.json describes it.
import { characters, optionsProblem, type PublishingOptions } from './options'

export type Kind = 'reel' | 'post'

/** One queued item, as Studio wrote it. */
export interface QueueItem {
  id: string
  kind: Kind
  /** ISO 8601 moment with its offset. */
  at: string
  name: string
  cf: string | null
  caption: string
  files: string[]
  keys: string[]
  /** The publishing options; absent on items queued before them. */
  options?: PublishingOptions
}

export type ManifestRead =
  | { ok: true; items: QueueItem[]; warnings: string[] }
  | { ok: false; error: string }

const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/
const SUPPORTED = 1

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStringList = (value: unknown, max: number): value is string[] =>
  Array.isArray(value) &&
  value.length >= 1 &&
  value.length <= max &&
  value.every((entry) => typeof entry === 'string' && entry.length > 0)

/** Why `entry` is not a valid item, or null when it is one. */
function itemProblem(entry: unknown): string | null {
  if (!isObject(entry)) return 'not an object'
  const { id, kind, at, name, cf, caption, files, keys, options } = entry
  if (typeof id !== 'string' || id === '') return 'no id'
  if (kind !== 'reel' && kind !== 'post') return 'unknown kind'
  if (typeof at !== 'string' || !AT.test(at) || Number.isNaN(Date.parse(at)))
    return '`at` is not a moment with its offset'
  if (typeof name !== 'string') return 'name is not a string'
  if (cf !== null && typeof cf !== 'string') return 'cf is neither a string nor null'
  if (typeof caption !== 'string' || caption === '' || characters(caption) > 2200)
    return 'caption is empty or longer than 2,200 characters'
  const max = kind === 'reel' ? 1 : 10
  if (!isStringList(files, max)) return `files is not a list of 1 to ${max} URLs`
  if (!isStringList(keys, max)) return `keys is not a list of 1 to ${max} keys`
  return optionsProblem(options, kind, files.length)
}

/**
 * Parse the text of manifest.json. Not JSON, no supported version or no item
 * list refuses the whole manifest; an invalid item is skipped with a warning,
 * as Studio does.
 */
export function parseManifest(text: string): ManifestRead {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, error: 'manifest.json is not valid JSON' }
  }
  if (!isObject(data)) return { ok: false, error: 'manifest.json is not an object' }
  if (data.version !== SUPPORTED)
    return {
      ok: false,
      error:
        data.version === undefined
          ? `manifest.json has no version, the publisher reads version ${SUPPORTED}`
          : `manifest.json: version ${JSON.stringify(data.version)} is not supported, the publisher reads version ${SUPPORTED}`,
    }
  if (!Array.isArray(data.items)) return { ok: false, error: 'manifest.json: items is not a list' }

  const items: QueueItem[] = []
  const warnings: string[] = []
  data.items.forEach((entry: unknown, index: number) => {
    const problem = itemProblem(entry)
    if (problem === null) items.push(entry as QueueItem)
    else warnings.push(`manifest.json: item ${index + 1} skipped, ${problem}`)
  })
  return { ok: true, items, warnings }
}
