/**
 * The Python the reader test rests on: its numbers (an int is a bigint, a float a number, as
 * packages/project's pyjson reads them), `sum`, `min`, the true division, `statistics.median`,
 * ReelForge's `number()`, and the JSON of the files and of the keys (`json.dumps` with
 * `sort_keys` and compact separators, hashed with SHA-256).
 */

import { createHash } from 'node:crypto'
import { py, readerSettings } from '@social-forge/project'
import type { Py } from '@social-forge/models'
import { repr as floatRepr, sum as floatSum } from '@social-forge/pyformat'

/** A Python int (bigint) or float (number). */
export type Num = bigint | number

export const isNum = (value: unknown): value is Num => typeof value === 'bigint' || typeof value === 'number'

/** ReelForge's number(): a score as people write it, 9 rather than 9.0; an int stays as it is. */
export function num(value: Num): Num {
  return typeof value === 'bigint' ? value : readerSettings.number(value)
}

/** sum(values): exact while every value is an int; from the first float on, the float path of
 * CPython (Neumaier's compensated sum), the ints in it as doubles. */
export function sum(values: readonly Num[]): Num {
  let whole = 0n
  let n = 0
  for (; n < values.length; n++) {
    const value = values[n]!
    if (typeof value !== 'bigint') break
    whole += value
  }
  if (n === values.length) return whole
  return floatSum([Number(whole), ...values.slice(n).map(Number)])
}

/** a / b, Python's true division: always a float. */
export const div = (a: Num, b: Num): number => Number(a) / Number(b)

/** a < b for two numbers of either kind. */
export const less = (a: Num, b: Num): boolean => a < b

/** min(values): the first of the lowest, of its own kind. */
export function min(values: readonly Num[]): Num {
  let found = values[0]!
  for (const value of values.slice(1)) if (less(value, found)) found = value
  return found
}

/** statistics.median(values) */
export function median(values: readonly Num[]): Num {
  const ordered = [...values].sort((a, b) => (less(a, b) ? -1 : less(b, a) ? 1 : 0))
  const middle = Math.floor(ordered.length / 2)
  if (ordered.length % 2 === 1) return ordered[middle]!
  const pair = sum([ordered[middle - 1]!, ordered[middle]!])
  return div(pair, 2n)
}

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
