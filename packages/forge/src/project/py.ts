/**
 * Python's values and the few builtins the readers lean on, so that what they print reads as
 * ReelForge's did: the values of TOML and JSON as Python holds them (an int is a `bigint`, a float
 * a `number`, a table or an object an ordered `Map`), `str()` and `repr()` of them, `json.dumps`,
 * `str.strip`, `sorted` of strings and the OSError lines.
 */

import { repr as floatRepr } from '../util/pyformat.ts'

/** A Python value as tomllib or json.loads gives it. */
export type Py = string | bigint | number | boolean | null | Py[] | PyDict | PyDate | PyTime | PyDateTime
/** A dict: insertion order, string keys (JavaScript objects would move the numeric ones first). */
export type PyDict = Map<string, Py>

const pad = (n: number, width = 2): string => String(n).padStart(width, '0')

/** datetime.date */
export class PyDate {
  readonly year: number
  readonly month: number
  readonly day: number
  constructor(
    year: number,
    month: number,
    day: number,
  ) {
    this.year = year
    this.month = month
    this.day = day
  }
  toString(): string {
    return `${pad(this.year, 4)}-${pad(this.month)}-${pad(this.day)}`
  }
  repr(): string {
    return `datetime.date(${this.year}, ${this.month}, ${this.day})`
  }
}

/** datetime.time */
export class PyTime {
  readonly hour: number
  readonly minute: number
  readonly second: number
  readonly micro: number
  constructor(
    hour: number,
    minute: number,
    second: number,
    micro: number,
  ) {
    this.hour = hour
    this.minute = minute
    this.second = second
    this.micro = micro
  }
  toString(): string {
    const micro = this.micro ? `.${pad(this.micro, 6)}` : ''
    return `${pad(this.hour)}:${pad(this.minute)}:${pad(this.second)}${micro}`
  }
  repr(): string {
    return `datetime.time(${timeArgs(this)})`
  }
}

function timeArgs(time: { hour: number; minute: number; second: number; micro: number }): string {
  const args = [time.hour, time.minute]
  if (time.second || time.micro) args.push(time.second)
  if (time.micro) args.push(time.micro)
  return args.join(', ')
}

/** datetime.datetime, naive (`offset` null) or with a fixed offset in minutes. */
export class PyDateTime {
  readonly date: PyDate
  readonly time: PyTime
  readonly offset: number | null
  constructor(
    date: PyDate,
    time: PyTime,
    offset: number | null,
  ) {
    this.date = date
    this.time = time
    this.offset = offset
  }
  private zone(): string {
    if (this.offset === null) return ''
    const sign = this.offset < 0 ? '-' : '+'
    const minutes = Math.abs(this.offset)
    return `${sign}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
  }
  toString(): string {
    return `${this.date} ${this.time}${this.zone()}`
  }
  repr(): string {
    const { year, month, day } = this.date
    let zone = ''
    if (this.offset === 0) zone = ', tzinfo=datetime.timezone.utc'
    else if (this.offset !== null) zone = `, tzinfo=datetime.timezone(datetime.timedelta(${delta(this.offset)}))`
    return `datetime.datetime(${year}, ${month}, ${day}, ${timeArgs(this.time)}${zone})`
  }
}

function delta(minutes: number): string {
  // timedelta keeps days and seconds, the seconds never negative.
  const seconds = minutes * 60
  const days = Math.floor(seconds / 86400)
  const rest = seconds - days * 86400
  return [days ? `days=${days}` : '', rest ? `seconds=${rest}` : ''].filter(Boolean).join(', ')
}

export const isDict = (value: unknown): value is PyDict => value instanceof Map
export const isList = (value: unknown): value is Py[] => Array.isArray(value)
/** isinstance(value, int) and not isinstance(value, bool) */
export const isInt = (value: unknown): value is bigint => typeof value === 'bigint'
/** isinstance(value, int | float) and not isinstance(value, bool) */
export const isNumber = (value: unknown): value is bigint | number => typeof value === 'bigint' || typeof value === 'number'

// The characters str.isspace() calls whitespace.
/** The characters of str.isspace(), for a regular expression class. */
export const SPACE = '\\t\\n\\v\\f\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'
const LEADING = new RegExp(`^[${SPACE}]+`)
const TRAILING = new RegExp(`[${SPACE}]+$`)
export const SPACES = new RegExp(`[${SPACE}]`)

/** str.strip() */
export function strip(text: string): string {
  return text.replace(LEADING, '').replace(TRAILING, '')
}

/** str.rstrip() */
export function rstrip(text: string): string {
  return text.replace(TRAILING, '')
}

/** isinstance(value, str) and bool(value.strip()): the non-empty strings the readers accept. */
export function filled(value: unknown): value is string {
  return typeof value === 'string' && strip(value) !== ''
}

/** Python's truthiness of a value. */
export function truthy(value: Py | undefined): boolean {
  if (value === undefined || value === null || value === false) return false
  if (typeof value === 'string' || Array.isArray(value)) return value.length > 0
  if (value instanceof Map) return value.size > 0
  if (typeof value === 'bigint') return value !== 0n
  if (typeof value === 'number') return value !== 0
  return true
}

/** Code-point comparison, as Python compares strings (JavaScript compares UTF-16 units). */
export function compare(a: string, b: string): number {
  const left = [...a]
  const right = [...b]
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i]!.codePointAt(0)!
    const y = right[i]!.codePointAt(0)!
    if (x !== y) return x - y
  }
  return left.length - right.length
}

/** sorted(strings) */
export function sorted(strings: Iterable<string>): string[] {
  return [...strings].sort(compare)
}

/** Python's == on two values (lists and dicts by content, 1 == 1.0, True == 1). */
export function equal(a: Py | undefined, b: Py | undefined): boolean {
  const number = (value: unknown): number | bigint | undefined =>
    typeof value === 'boolean' ? (value ? 1n : 0n) : typeof value === 'bigint' || typeof value === 'number' ? value : undefined
  const x = number(a)
  const y = number(b)
  if (x !== undefined && y !== undefined) return x == y // eslint-disable-line eqeqeq
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => equal(item, b[i]))
  if (a instanceof Map && b instanceof Map) {
    return a.size === b.size && [...a].every(([key, value]) => b.has(key) && equal(value, b.get(key)))
  }
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null) return String(a) === String(b) && a.constructor === b.constructor
  return a === b
}

/** `value in values`, by Python's == */
export function within(value: Py | undefined, values: readonly Py[]): boolean {
  return values.some((item) => equal(value, item))
}

/** Python's hash()-based len(set(values)) for the hashable values the readers count. */
export function distinct(values: readonly Py[]): number {
  const seen: Py[] = []
  for (const value of values) if (!within(value, seen)) seen.push(value)
  return seen.length
}

/** str(value) */
export function str(value: Py | undefined): string {
  return typeof value === 'string' ? value : repr(value)
}

/** repr(value) */
export function repr(value: Py | undefined): string {
  if (value === undefined || value === null) return 'None'
  if (typeof value === 'string') return reprString(value)
  if (typeof value === 'boolean') return value ? 'True' : 'False'
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number') return floatRepr(value)
  if (Array.isArray(value)) return `[${value.map(repr).join(', ')}]`
  if (value instanceof Map) return `{${[...value].map(([key, item]) => `${reprString(key)}: ${repr(item)}`).join(', ')}}`
  return value.repr()
}

/** repr() of a tuple of strings: ('a',) or ('a', 'b'). */
export function reprTuple(items: readonly string[]): string {
  return items.length === 1 ? `(${reprString(items[0]!)},)` : `(${items.map(reprString).join(', ')})`
}

// What str.isprintable() refuses: other (Cc, Cf, Cs, Co, Cn) and separators but the space.
const UNPRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u

/** repr() of a str: single quotes unless it has some and no double ones. */
export function reprString(text: string): string {
  const quote = text.includes("'") && !text.includes('"') ? '"' : "'"
  let out = quote
  for (const char of text) {
    const code = char.codePointAt(0)!
    if (char === quote || char === '\\') out += `\\${char}`
    else if (char === '\t') out += '\\t'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char !== ' ' && UNPRINTABLE.test(char)) {
      if (code < 0x100) out += `\\x${code.toString(16).padStart(2, '0')}`
      else if (code < 0x10000) out += `\\u${code.toString(16).padStart(4, '0')}`
      else out += `\\U${code.toString(16).padStart(8, '0')}`
    } else out += char
  }
  return out + quote
}

/** json.dumps(text): a JSON string as Python writes it, with ensure_ascii=False unless `ascii`. */
export function jsonString(text: string, ascii = false): string {
  let out = '"'
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    const code = char.charCodeAt(0)
    if (ascii && code > 0x7e) {
      out += `\\u${code.toString(16).padStart(4, '0')}`
      continue
    }
    if (char === '"') out += '\\"'
    else if (char === '\\') out += '\\\\'
    else if (char === '\n') out += '\\n'
    else if (char === '\r') out += '\\r'
    else if (char === '\t') out += '\\t'
    else if (char === '\b') out += '\\b'
    else if (char === '\f') out += '\\f'
    else if (code < 0x20) out += `\\u${code.toString(16).padStart(4, '0')}`
    else out += char
  }
  return out + '"'
}

function jsonNumber(value: number): string {
  if (Number.isNaN(value)) return 'NaN'
  if (value === Infinity) return 'Infinity'
  if (value === -Infinity) return '-Infinity'
  return floatRepr(value)
}

/** A value of json.dumps: a Py value, or a plain object (its keys in their order). */
export type Json = Py | undefined | { [key: string]: Json } | Json[]

/** json.dumps(value, ensure_ascii=False, indent=indent); without indent, the one-line form;
 * `ascii` for json.dumps's default ensure_ascii=True. */
export function dumps(value: Json, indent?: number, ascii = false): string {
  return dump(value, indent, 0, ascii)
}

function dump(value: Json, indent: number | undefined, level: number, ascii: boolean): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return jsonString(value, ascii)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number') return jsonNumber(value)
  if (value instanceof PyDate || value instanceof PyTime || value instanceof PyDateTime) {
    throw new TypeError(`Object of type ${value.constructor.name} is not JSON serializable`)
  }
  const entries: Array<[string | null, Json]> = Array.isArray(value)
    ? value.map((item) => [null, item])
    : value instanceof Map
      ? [...value]
      : Object.entries(value)
  const [open, close] = Array.isArray(value) ? ['[', ']'] : ['{', '}']
  if (entries.length === 0) return open + close
  const item = ([key, item]: [string | null, Json]): string =>
    (key === null ? '' : `${jsonString(key, ascii)}: `) + dump(item, indent, level + 1, ascii)
  if (indent === undefined) return open + entries.map(item).join(', ') + close
  const inner = '\n' + ' '.repeat(indent * (level + 1))
  return open + inner + entries.map(item).join(',' + inner) + '\n' + ' '.repeat(indent * level) + close
}

// The errno lines of an OSError, as str(error) writes them, for the codes the readers meet.
const ERRNO: Record<string, [number, string]> = {
  ENOENT: [2, 'No such file or directory'],
  EACCES: [13, 'Permission denied'],
  EPERM: [1, 'Operation not permitted'],
  ENOTDIR: [20, 'Not a directory'],
  EISDIR: [21, 'Is a directory'],
  ELOOP: [62, 'Too many levels of symbolic links'],
  ENAMETOOLONG: [63, 'File name too long'],
}

/** str(OSError) for `error` on `filename`: "[Errno 2] No such file or directory: 'x'". */
export function oserror(error: unknown, filename: string): string {
  const code = (error as NodeJS.ErrnoException).code ?? ''
  const [errno, text] = ERRNO[code] ?? [0, (error as Error).message]
  return `[Errno ${errno}] ${text}: ${reprString(filename)}`
}

/** OSError.strerror for `error`: "No such file or directory". */
export function strerror(error: unknown): string {
  const code = (error as NodeJS.ErrnoException).code ?? ''
  return ERRNO[code]?.[1] ?? (error as Error).message
}

/** Whether `error` is an OSError of the file system (and not a bug). */
export function isOsError(error: unknown): boolean {
  return typeof (error as NodeJS.ErrnoException | undefined)?.code === 'string'
}

// The line ends of str.splitlines().
const LINE_ENDS = /\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/

/** str.splitlines() */
export function splitlines(text: string): string[] {
  if (text === '') return []
  const lines = text.split(LINE_ENDS)
  if (LINE_ENDS.test(text.slice(-1))) lines.pop()
  return lines
}

/** str.splitlines(keepends=True) */
export function splitlinesKeep(text: string): string[] {
  const lines: string[] = []
  const ends = new RegExp(LINE_ENDS.source, 'g')
  let start = 0
  for (let found = ends.exec(text); found; found = ends.exec(text)) {
    lines.push(text.slice(start, found.index + found[0].length))
    start = found.index + found[0].length
  }
  if (start < text.length) lines.push(text.slice(start))
  return lines
}
