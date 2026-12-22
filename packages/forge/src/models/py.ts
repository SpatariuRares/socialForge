/**
 * The Python semantics the models and the blocks rely on, over the values of copy.json and
 * facts.json as packages/project reads them (pyjson: objects are ordered Maps, an integer is a
 * bigint, a float a number). ReelForge's compose runs on whatever copy.json holds: a field of the
 * wrong type raises Python's own TypeError, KeyError or AttributeError, which the reader test
 * reports as «copy.json does not compose (<message>)». These helpers raise the same
 * (PyException, with Python's class name and message) at the same operations, so a wrong
 * copy.json fails here as it fails in ReelForge.
 */

import { py } from '../project/index.ts'
import { sum as floatSum } from '../util/pyformat.ts'
import { CASEFOLD, LOWER_KEPT } from './casefold.ts'

const RAISED = Symbol.for('@social-forge/models.PyException')

export type Py = py.Py
export type PyDict = py.PyDict
/** A Python number: an int (bigint) or a float (number). */
export type Num = bigint | number

/** A Python exception that is not a stop: `type` is its class name (KeyError, TypeError, …) and
 * the message is `str(error)`. */
export class PyException extends Error {
  readonly [RAISED] = true

  readonly type: string
  constructor(
    type: string,
    message: string,
  ) {
    super(message)
    this.type = type
    this.name = type
  }

  // An error of any copy of this package (a brand pack module may load its own copy).
  static override [Symbol.hasInstance](value: unknown): boolean {
    return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[RAISED] === true
  }
}

export const typeError = (message: string): PyException => new PyException('TypeError', message)
export const attributeError = (value: unknown, name: string): PyException =>
  new PyException('AttributeError', `'${typeName(value)}' object has no attribute '${name}'`)

/** type(value).__name__ */
export function typeName(value: unknown): string {
  if (value === null || value === undefined) return 'NoneType'
  if (typeof value === 'string') return 'str'
  if (typeof value === 'boolean') return 'bool'
  if (typeof value === 'bigint') return 'int'
  if (typeof value === 'number') return 'float'
  if (Array.isArray(value)) return 'list'
  if (value instanceof Map) return 'dict'
  if (typeof value === 'function') return 'function'
  return 'object'
}

export const isDict = (value: unknown): value is PyDict => value instanceof Map
export const isList = (value: unknown): value is Py[] => Array.isArray(value)
export const isStr = (value: unknown): value is string => typeof value === 'string'
/** isinstance(value, int), bools included */
export const isInt = (value: unknown): value is bigint | boolean => typeof value === 'bigint' || typeof value === 'boolean'

/** A dict key or set element must be hashable: lists and dicts are not. */
export function hashable(value: unknown, as: 'dict key' | 'set element' = 'dict key'): void {
  if (Array.isArray(value) || value instanceof Map) throw typeError(`cannot use '${typeName(value)}' as a ${as} (unhashable type: '${typeName(value)}')`)
}

/** The Map key of a hashable value: only strings are keys of the dicts of JSON. */
function key(value: unknown): string | undefined {
  hashable(value)
  return typeof value === 'string' ? value : undefined
}

/** value[index] */
export function item(value: unknown, index: Py | undefined): Py {
  if (value instanceof Map) {
    const found = key(index)
    if (found === undefined || !value.has(found)) throw new PyException('KeyError', py.repr(index))
    return value.get(found)!
  }
  if (Array.isArray(value)) {
    if (typeof index === 'bigint' || typeof index === 'boolean') {
      let n = Number(index === true ? 1n : index === false ? 0n : index)
      if (n < 0) n += value.length
      if (n < 0 || n >= value.length) throw new PyException('IndexError', 'list index out of range')
      return value[n]!
    }
    throw typeError(`list indices must be integers or slices, not ${typeName(index)}`)
  }
  if (typeof value === 'string') {
    if (typeof index === 'bigint' || typeof index === 'boolean') {
      const chars = [...value]
      let n = Number(index === true ? 1n : index === false ? 0n : index)
      if (n < 0) n += chars.length
      if (n < 0 || n >= chars.length) throw new PyException('IndexError', 'string index out of range')
      return chars[n]!
    }
    throw typeError(`string indices must be integers, not '${typeName(index)}'`)
  }
  throw typeError(`'${typeName(value)}' object is not subscriptable`)
}

/** value.get(name, fallback): only a dict has it. */
export function get(value: unknown, name: Py, fallback: Py | undefined = null): Py | undefined {
  if (!(value instanceof Map)) throw attributeError(value, 'get')
  const found = key(name)
  return found !== undefined && value.has(found) ? value.get(found) : fallback
}

/** `needle in haystack` */
export function contains(haystack: unknown, needle: Py | undefined): boolean {
  if (haystack instanceof Map) {
    const found = key(needle)
    return found !== undefined && haystack.has(found)
  }
  if (Array.isArray(haystack)) return py.within(needle, haystack)
  if (typeof haystack === 'string') {
    if (typeof needle !== 'string') throw typeError(`'in <string>' requires string as left operand, not ${typeName(needle)}`)
    return haystack.includes(needle)
  }
  throw typeError(`argument of type '${typeName(haystack)}' is not a container or iterable`)
}

/** iter(value): the items of a list, the keys of a dict, the characters of a str. */
export function iter(value: unknown): Py[] {
  if (Array.isArray(value)) return value
  if (value instanceof Map) return [...value.keys()]
  if (typeof value === 'string') return [...value]
  throw typeError(`'${typeName(value)}' object is not iterable`)
}

/** len(value), in code points for a str. */
export function len(value: unknown): number {
  if (typeof value === 'string') return [...value].length
  if (Array.isArray(value)) return value.length
  if (value instanceof Map) return value.size
  throw typeError(`object of type '${typeName(value)}' has no len()`)
}

/** `a, b = value`: a pair. */
export function pair(value: unknown): [Py, Py] {
  if (!(Array.isArray(value) || value instanceof Map || typeof value === 'string')) throw typeError(`cannot unpack non-iterable ${typeName(value)} object`)
  const items = iter(value)
  if (items.length < 2) throw new PyException('ValueError', `not enough values to unpack (expected 2, got ${items.length})`)
  if (items.length > 2) throw new PyException('ValueError', `too many values to unpack (expected 2, got ${items.length})`)
  return [items[0]!, items[1]!]
}

/** The second item of each pair of `value` (`[row for _, row in value]`). */
export function seconds(value: unknown): Py[] {
  return iter(value).map((entry) => pair(entry)[1])
}

/** `{**value}`: the items of a dict. */
export function mapping(value: unknown): PyDict {
  if (!(value instanceof Map)) throw typeError(`'${typeName(value)}' object is not a mapping`)
  return value
}

/** `dict(value, **extra)`: a copy of the dict `value` with `extra` set, in Python's order. */
export function dict(value: unknown, extra: Record<string, Py> = {}): PyDict {
  let found: PyDict
  if (value instanceof Map) found = new Map(value)
  else {
    found = new Map()
    const items = iter(value)
    items.forEach((entry, n) => {
      if (!(Array.isArray(entry) || entry instanceof Map || typeof entry === 'string')) throw typeError(`cannot convert dictionary update sequence element #${n} to a sequence`)
      const parts = iter(entry)
      if (parts.length !== 2) throw new PyException('ValueError', `dictionary update sequence element #${n} has length ${parts.length}; 2 is required`)
      found.set(key(parts[0]) ?? (unsupportedKey(parts[0]) as never), parts[1]!)
    })
  }
  for (const [name, item] of Object.entries(extra)) found.set(name, item)
  return found
}

function unsupportedKey(value: unknown): never {
  throw typeError(`a dict key of type '${typeName(value)}' is not supported here`)
}

/** `{a: 1, **value, b: 2}` and the like: the dicts merged in order, the first key's place kept. */
export function merged(...parts: (PyDict | Record<string, Py>)[]): PyDict {
  const found: PyDict = new Map()
  for (const part of parts) {
    if (part instanceof Map) for (const [name, value] of part) found.set(name, value)
    else for (const [name, value] of Object.entries(part)) found.set(name, value)
  }
  return found
}

/** A plain dict from an object literal, in its order. */
export function d(entries: Record<string, Py>): PyDict {
  return new Map(Object.entries(entries))
}

/** str(value) */
export const str = (value: Py | undefined): string => py.str(value)
/** repr(value) */
export const repr = (value: Py | undefined): string => py.repr(value)
/** Python's truthiness. */
export const truthy = (value: Py | undefined): boolean => py.truthy(value)
/** value == other */
export const equal = (a: Py | undefined, b: Py | undefined): boolean => py.equal(a, b)
/** sorted(strings), by code point. */
export const sorted = (strings: Iterable<string>): string[] => py.sorted(strings)

/** A str method on `value`: AttributeError on anything else. */
export function text(value: unknown, method: string): string {
  if (typeof value !== 'string') throw attributeError(value, method)
  return value
}

/** A str a regular expression runs on: TypeError on anything else. */
export function subject(value: unknown): string {
  if (typeof value !== 'string') throw typeError(`expected string or bytes-like object, got '${typeName(value)}'`)
  return value
}

/** `sep.join(items)`: every item a str. */
export function join(sep: string, items: readonly unknown[]): string {
  items.forEach((value, n) => {
    if (typeof value !== 'string') throw typeError(`sequence item ${n}: expected str instance, ${typeName(value)} found`)
  })
  return items.join(sep)
}

const WHITESPACE = new RegExp(`[${py.SPACE}]+`, 'u')

/** str.split() with no separator: runs of whitespace, none at the ends. */
export function split(value: string): string[] {
  return value.split(WHITESPACE).filter((word) => word !== '')
}

/** str.strip() */
export const strip = (value: string): string => py.strip(value)

/** str.lower(): JavaScript's toLowerCase (final sigma included), but for the code points Python
 * 3.14's Unicode 16 does not know yet. */
export function lower(value: string): string {
  if (![...value].some((char) => LOWER_KEPT.has(char))) return value.toLowerCase()
  return [...value].map((char) => (LOWER_KEPT.has(char) ? char : char.toLowerCase())).join('')
}

/** str.casefold(): Python's full case folding (casefold.ts, from the oracle). */
export function casefold(value: string): string {
  let out = ''
  for (const char of value) out += CASEFOLD.get(char) ?? (LOWER_KEPT.has(char) ? char : char.toLowerCase())
  return out
}

/** A number, int or float (no bool): `isinstance(value, (int, float)) and not bool`. */
export const isNumber = (value: unknown): value is Num => typeof value === 'bigint' || typeof value === 'number'

/** A Python number of `value`, bools as 0 and 1. */
function numeric(value: unknown, op: string, other: unknown, left: boolean): Num {
  if (typeof value === 'boolean') return value ? 1n : 0n
  if (typeof value === 'bigint' || typeof value === 'number') return value
  const [a, b] = left ? [value, other] : [other, value]
  throw typeError(`unsupported operand type(s) for ${op}: '${typeName(a)}' and '${typeName(b)}'`)
}

/** a + b on numbers: int + int is an int, anything with a float a float. */
export function add(a: unknown, b: unknown): Num {
  if (typeof a === 'string' && typeof b !== 'string') throw typeError(`can only concatenate str (not "${typeName(b)}") to str`)
  const x = numeric(a, '+', b, true)
  const y = numeric(b, '+', a, false)
  if (typeof x === 'bigint' && typeof y === 'bigint') return x + y
  return Number(x) + Number(y)
}

/** a - b */
export function sub(a: unknown, b: unknown): Num {
  const x = numeric(a, '-', b, true)
  const y = numeric(b, '-', a, false)
  if (typeof x === 'bigint' && typeof y === 'bigint') return x - y
  return Number(x) - Number(y)
}

/** a / b, always a float. */
export function div(a: unknown, b: unknown): number {
  const x = numeric(a, '/', b, true)
  const y = numeric(b, '/', a, false)
  if (Number(y) === 0) throw new PyException('ZeroDivisionError', typeof x === 'bigint' && typeof y === 'bigint' ? 'division by zero' : 'float division by zero')
  return Number(x) / Number(y)
}

const SYMBOLS = { lt: '<', le: '<=', gt: '>', ge: '>=' } as const

/** a < b and the others, between numbers or between strs (TypeError otherwise). */
export function compare(a: unknown, b: unknown, op: keyof typeof SYMBOLS): boolean {
  const asNumber = (value: unknown): Num | undefined => (typeof value === 'boolean' ? (value ? 1n : 0n) : isNumber(value) ? value : undefined)
  const x = asNumber(a)
  const y = asNumber(b)
  let order: number
  if (x !== undefined && y !== undefined) order = x < y ? -1 : x > y ? 1 : 0
  else if (typeof a === 'string' && typeof b === 'string') order = py.compare(a, b)
  else throw typeError(`'${SYMBOLS[op]}' not supported between instances of '${typeName(a)}' and '${typeName(b)}'`)
  if (op === 'lt') return order < 0
  if (op === 'le') return order <= 0
  if (op === 'gt') return order > 0
  return order >= 0
}

/** max(a, b): the first of the largest, as Python keeps it. */
export function max(a: Num, b: Num): Num {
  return compare(b, a, 'gt') ? b : a
}

/** min(a, b) */
export function min(a: Num, b: Num): Num {
  return compare(b, a, 'lt') ? b : a
}

/** round(x) of a float: an int, ties to even; an int stays itself. */
export function roundInt(x: Num): bigint {
  if (typeof x === 'bigint') return x
  const floor = Math.floor(x)
  const rest = x - floor
  let n = floor
  if (rest > 0.5 || (rest === 0.5 && floor % 2 !== 0)) n = floor + 1
  return BigInt(n)
}

/** sum(values) as CPython 3.14 does it: exact on ints, then, from the first float, in floats
 * with Neumaier's compensation (ints added as floats). */
export function sum(values: Iterable<Num>): Num {
  let total: bigint = 0n
  const items = [...values]
  let n = 0
  for (; n < items.length; n++) {
    const value = items[n]!
    if (typeof value !== 'bigint') break
    total += value
  }
  if (n === items.length) return total
  return floatSum([Number(total) + Number(items[n]!), ...items.slice(n + 1).map(Number)])
}

/** f"{value}" of a number. */
export const shown = (value: Num): string => py.str(value)
