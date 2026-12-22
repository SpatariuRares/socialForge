/**
 * The Python the reader test rests on: its numbers (an int is a bigint, a float a number, as
 * packages/project's pyjson reads them), `sum`, `min`, the true division, `statistics.median`,
 * ReelForge's `number()`, and the JSON of the files and of the keys (`json.dumps` with
 * `sort_keys` and compact separators, hashed with SHA-256).
 */

import { createHash } from 'node:crypto'
import { py, readerSettings } from '@social-forge/project'
import type { Py } from '@social-forge/models'
import { repr as floatRepr } from '@social-forge/pyformat'

/** A Python int (bigint) or float (number). */
export type Num = readerSettings.Num

export const isNum = (value: unknown): value is Num => typeof value === 'bigint' || typeof value === 'number'

// The numbers of the scores live in packages/project, with score() and combined().
export const { num, div, less, median } = readerSettings
export const sum = readerSettings.numSum
export const min = readerSettings.numMin

/** str(value) */
export const str = (value: Py | undefined): string => py.str(value)

/** json.dumps(value, ensure_ascii=False, indent=2) */
export const dumps = (value: py.Json): string => py.dumps(value, 2)

function jsonNumber(value: number): string {
  if (Number.isNaN(value)) return 'NaN'
  if (value === Infinity) return 'Infinity'
  if (value === -Infinity) return '-Infinity'
  return floatRepr(value)
}

/** json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":")) */
export function canonical(data: py.Json): string {
  if (data === null || data === undefined) return 'null'
  if (typeof data === 'string') return py.jsonString(data)
  if (typeof data === 'boolean') return data ? 'true' : 'false'
  if (typeof data === 'bigint') return data.toString()
  if (typeof data === 'number') return jsonNumber(data)
  if (Array.isArray(data)) return `[${data.map(canonical).join(',')}]`
  const entries: Array<[string, py.Json]> = data instanceof Map ? [...data] : Object.entries(data as Record<string, py.Json>)
  const keys = py.sorted(entries.map(([key]) => key))
  const byKey = new Map(entries)
  return `{${keys.map((key) => `${py.jsonString(key)}:${canonical(byKey.get(key))}`).join(',')}}`
}

/** hashlib.sha256(text.encode()).hexdigest()[:16] */
export const sha16 = (text: string): string => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16)
