// SPDX-License-Identifier: MIT
// SPDX-FileCopyrightText: 2021 Taneli Hukkinen
//
// A port of Python 3.14's tomllib (Lib/tomllib/_parser.py and _re.py, from tomli, MIT license),
// step for step, so that ReelForge's configuration reads the same here: an integer is a bigint
// and a float a number (`info --json` writes 7.0 and 7 apart), tables are ordered Maps, and a
// file that is not TOML stops with tomllib's own line, position included. Positions count code
// points, as Python's do.

import { PyDate, PyDateTime, PyTime, reprString, reprTuple, type Py, type PyDict } from './py.ts'

type Key = string[]

/** A document that is not valid TOML: `str(error)` is tomllib's line. */
export class TOMLDecodeError extends Error {
  readonly msg: string
  constructor(
    msg: string,
    doc: string,
    pos: number,
  ) {
    super(`${msg} (at ${coordinates(doc, pos)})`)
    this.msg = msg
    this.name = 'TOMLDecodeError'
  }
}

function coordinates(doc: string, pos: number): string {
  if (pos >= doc.length) return 'end of document'
  const before = doc.slice(0, pos)
  const lineno = before.split('\n').length
  const start = before.lastIndexOf('\n') + 1
  const colno = [...before.slice(start)].length + 1
  return `line ${lineno}, column ${colno}`
}

const range = (from: number, to: number): string[] => Array.from({ length: to - from }, (_, i) => String.fromCharCode(from + i))
const ASCII_CTRL = new Set([...range(0, 32), '\x7f'])
const without = (set: Set<string>, chars: string): Set<string> => new Set([...set].filter((c) => !chars.includes(c)))
const ILLEGAL_BASIC_STR_CHARS = without(ASCII_CTRL, '\t')
const ILLEGAL_MULTILINE_BASIC_STR_CHARS = without(ASCII_CTRL, '\t\n')
const ILLEGAL_LITERAL_STR_CHARS = ILLEGAL_BASIC_STR_CHARS
const ILLEGAL_MULTILINE_LITERAL_STR_CHARS = ILLEGAL_MULTILINE_BASIC_STR_CHARS
const ILLEGAL_COMMENT_CHARS = ILLEGAL_BASIC_STR_CHARS
const TOML_WS = new Set(' \t')
const TOML_WS_AND_NEWLINE = new Set(' \t\n')
const BARE_KEY_CHARS = new Set('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_')
const KEY_INITIAL_CHARS = new Set([...BARE_KEY_CHARS, '"', "'"])
const HEXDIGIT_CHARS = new Set('abcdefABCDEF0123456789')
const BASIC_STR_ESCAPE_REPLACEMENTS: Record<string, string> = {
  '\\b': '\u0008',
  '\\t': '\u0009',
  '\\n': '\u000A',
  '\\f': '\u000C',
  '\\r': '\u000D',
  '\\"': '\u0022',
  '\\\\': '\u005C',
}
// sys.getrecursionlimit()
const MAX_KEY_PARTS = 1000

const TIME = '([01][0-9]|2[0-3]):([0-5][0-9]):([0-5][0-9])(?:\\.([0-9]{1,6})[0-9]*)?'
const RE_NUMBER = new RegExp(
  '0(?:x[0-9A-Fa-f](?:_?[0-9A-Fa-f])*|b[01](?:_?[01])*|o[0-7](?:_?[0-7])*)' +
    '|[+-]?(?:0|[1-9](?:_?[0-9])*)((?:\\.[0-9](?:_?[0-9])*)?(?:[eE][+-]?[0-9](?:_?[0-9])*)?)',
  'y',
)
const RE_LOCALTIME = new RegExp(TIME, 'y')
const RE_DATETIME = new RegExp(
  `([0-9]{4})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])(?:[Tt ]${TIME}(?:([Zz])|([+-])([01][0-9]|2[0-3]):([0-5][0-9]))?)?`,
  'y',
)

function match(regex: RegExp, src: string, pos: number): RegExpExecArray | null {
  regex.lastIndex = pos
  return regex.exec(src)
}

/** tomllib.loads(s) */
export function loads(s: string): PyDict {
  // The spec allows converting "\r\n" to "\n", even in string literals.
  const src = s.replaceAll('\r\n', '\n')
  let pos = 0
  const out = new Output()
  let header: Key = []
  for (;;) {
    pos = skipChars(src, pos, TOML_WS)
    let char = src[pos]
    if (char === undefined) break
    if (char === '\n') {
      pos += 1
      continue
    }
    if (KEY_INITIAL_CHARS.has(char)) {
      pos = keyValueRule(src, pos, out, header)
      pos = skipChars(src, pos, TOML_WS)
    } else if (char === '[') {
      const second = src[pos + 1]
      out.flags.finalizePending()
      ;[pos, header] = second === '[' ? createListRule(src, pos, out) : createDictRule(src, pos, out)
      pos = skipChars(src, pos, TOML_WS)
    } else if (char !== '#') {
      throw new TOMLDecodeError('Invalid statement', src, pos)
    }
    pos = skipComment(src, pos)
    char = src[pos]
    if (char === undefined) break
    if (char !== '\n') throw new TOMLDecodeError('Expected newline or end of document after a statement', src, pos)
    pos += 1
  }
  return out.data.dict
}

const FROZEN = 0
const EXPLICIT_NEST = 1

interface FlagNode {
  flags: Set<number>
  recursive: Set<number>
  nested: Map<string, FlagNode>
}

const node = (): FlagNode => ({ flags: new Set(), recursive: new Set(), nested: new Map() })

/** Flags that map to parsed keys/namespaces. */
class Flags {
  private flagsOf = new Map<string, FlagNode>()
  private pending = new Map<string, [Key, number]>()

  addPending(key: Key, flag: number): void {
    this.pending.set(JSON.stringify([key, flag]), [key, flag])
  }

  finalizePending(): void {
    for (const [key, flag] of this.pending.values()) this.set(key, flag, false)
    this.pending.clear()
  }

  unsetAll(key: Key): void {
    let cont = this.flagsOf
    for (const k of key.slice(0, -1)) {
      const next = cont.get(k)
      if (next === undefined) return
      cont = next.nested
    }
    cont.delete(key[key.length - 1]!)
  }

  set(key: Key, flag: number, recursive: boolean): void {
    let cont = this.flagsOf
    for (const k of key.slice(0, -1)) {
      if (!cont.has(k)) cont.set(k, node())
      cont = cont.get(k)!.nested
    }
    const stem = key[key.length - 1]!
    if (!cont.has(stem)) cont.set(stem, node())
    ;(recursive ? cont.get(stem)!.recursive : cont.get(stem)!.flags).add(flag)
  }

  is(key: Key, flag: number): boolean {
    if (key.length === 0) return false
    let cont = this.flagsOf
    for (const k of key.slice(0, -1)) {
      const inner = cont.get(k)
      if (inner === undefined) return false
      if (inner.recursive.has(flag)) return true
      cont = inner.nested
    }
    const found = cont.get(key[key.length - 1]!)
    return found !== undefined && (found.flags.has(flag) || found.recursive.has(flag))
  }
}

class KeyError extends Error {}

class NestedDict {
  readonly dict: PyDict = new Map()

  getOrCreateNest(key: Key, accessLists = true): PyDict {
    let cont: Py = this.dict
    for (const k of key) {
      const dict = cont as PyDict
      if (!dict.has(k)) dict.set(k, new Map())
      cont = dict.get(k)!
      if (accessLists && Array.isArray(cont)) cont = cont[cont.length - 1]!
      if (!(cont instanceof Map)) throw new KeyError('There is no nest behind this key')
    }
    return cont as PyDict
  }

  appendNestToList(key: Key): void {
    const cont = this.getOrCreateNest(key.slice(0, -1))
    const last = key[key.length - 1]!
    if (cont.has(last)) {
      const list = cont.get(last)
      if (!Array.isArray(list)) throw new KeyError('An object other than list found behind this key')
      list.push(new Map())
    } else {
      cont.set(last, [new Map()])
    }
  }
}

class Output {
  readonly data = new NestedDict()
  readonly flags = new Flags()
}

function skipChars(src: string, pos: number, chars: Set<string>): number {
  while (pos < src.length && chars.has(src[pos]!)) pos += 1
  return pos
}

function skipUntil(src: string, pos: number, expect: string, errorOn: Set<string>, errorOnEof: boolean): number {
  let newPos = src.indexOf(expect, pos)
  if (newPos < 0) {
    newPos = src.length
    if (errorOnEof) throw new TOMLDecodeError(`Expected ${reprString(expect)}`, src, newPos)
  }
  for (let i = pos; i < newPos; i++) {
    if (errorOn.has(src[i]!)) throw new TOMLDecodeError(`Found invalid character ${reprString(src[i]!)}`, src, i)
  }
  return newPos
}

function skipComment(src: string, pos: number): number {
  if (src[pos] === '#') return skipUntil(src, pos + 1, '\n', ILLEGAL_COMMENT_CHARS, false)
  return pos
}

function skipCommentsAndArrayWs(src: string, pos: number): number {
  for (;;) {
    const before = pos
    pos = skipChars(src, pos, TOML_WS_AND_NEWLINE)
    pos = skipComment(src, pos)
    if (pos === before) return pos
  }
}

function createDictRule(src: string, pos: number, out: Output): [number, Key] {
  pos += 1
  pos = skipChars(src, pos, TOML_WS)
  let key: Key
  ;[pos, key] = parseKey(src, pos)
  if (out.flags.is(key, EXPLICIT_NEST) || out.flags.is(key, FROZEN)) {
    throw new TOMLDecodeError(`Cannot declare ${reprTuple(key)} twice`, src, pos)
  }
  out.flags.set(key, EXPLICIT_NEST, false)
  try {
    out.data.getOrCreateNest(key)
  } catch (error) {
    if (error instanceof KeyError) throw new TOMLDecodeError('Cannot overwrite a value', src, pos)
    throw error
  }
  if (!src.startsWith(']', pos)) throw new TOMLDecodeError("Expected ']' at the end of a table declaration", src, pos)
  return [pos + 1, key]
}

function createListRule(src: string, pos: number, out: Output): [number, Key] {
  pos += 2
  pos = skipChars(src, pos, TOML_WS)
  let key: Key
  ;[pos, key] = parseKey(src, pos)
  if (out.flags.is(key, FROZEN)) throw new TOMLDecodeError(`Cannot mutate immutable namespace ${reprTuple(key)}`, src, pos)
  out.flags.unsetAll(key)
  out.flags.set(key, EXPLICIT_NEST, false)
  try {
    out.data.appendNestToList(key)
  } catch (error) {
    if (error instanceof KeyError) throw new TOMLDecodeError('Cannot overwrite a value', src, pos)
    throw error
  }
  if (!src.startsWith(']]', pos)) throw new TOMLDecodeError("Expected ']]' at the end of an array declaration", src, pos)
  return [pos + 2, key]
}

function keyValueRule(src: string, pos: number, out: Output, header: Key): number {
  let key: Key
  let value: Py
  ;[pos, key, value] = parseKeyValuePair(src, pos)
  const parent = key.slice(0, -1)
  const stem = key[key.length - 1]!
  const absParent = [...header, ...parent]
  for (let i = 1; i < key.length; i++) {
    const contKey = [...header, ...key.slice(0, i)]
    if (out.flags.is(contKey, EXPLICIT_NEST)) throw new TOMLDecodeError(`Cannot redefine namespace ${reprTuple(contKey)}`, src, pos)
    out.flags.addPending(contKey, EXPLICIT_NEST)
  }
  if (out.flags.is(absParent, FROZEN)) {
    throw new TOMLDecodeError(`Cannot mutate immutable namespace ${reprTuple(absParent)}`, src, pos)
  }
  let nest: PyDict
  try {
    nest = out.data.getOrCreateNest(absParent)
  } catch (error) {
    if (error instanceof KeyError) throw new TOMLDecodeError('Cannot overwrite a value', src, pos)
    throw error
  }
  if (nest.has(stem)) throw new TOMLDecodeError('Cannot overwrite a value', src, pos)
  if (value instanceof Map || Array.isArray(value)) out.flags.set([...header, ...key], FROZEN, true)
  nest.set(stem, value)
  return pos
}

function parseKeyValuePair(src: string, pos: number): [number, Key, Py] {
  let key: Key
  ;[pos, key] = parseKey(src, pos)
  if (src[pos] !== '=') throw new TOMLDecodeError("Expected '=' after a key in a key/value pair", src, pos)
  pos += 1
  pos = skipChars(src, pos, TOML_WS)
  let value: Py
  ;[pos, value] = parseValue(src, pos)
  return [pos, key, value]
}

function parseKey(src: string, pos: number): [number, Key] {
  let part: string
  ;[pos, part] = parseKeyPart(src, pos)
  const key: Key = [part]
  pos = skipChars(src, pos, TOML_WS)
  for (;;) {
    if (src[pos] !== '.') return [pos, key]
    pos += 1
    pos = skipChars(src, pos, TOML_WS)
    ;[pos, part] = parseKeyPart(src, pos)
    key.push(part)
    if (key.length > MAX_KEY_PARTS) throw new RangeError(`TOML key has more than the allowed ${MAX_KEY_PARTS} parts`)
    pos = skipChars(src, pos, TOML_WS)
  }
}

function parseKeyPart(src: string, pos: number): [number, string] {
  const char = src[pos]
  if (char !== undefined && BARE_KEY_CHARS.has(char)) {
    const start = pos
    pos = skipChars(src, pos, BARE_KEY_CHARS)
    return [pos, src.slice(start, pos)]
  }
  if (char === "'") return parseLiteralStr(src, pos)
  if (char === '"') return parseOneLineBasicStr(src, pos)
  throw new TOMLDecodeError('Invalid initial character for a key part', src, pos)
}

function parseOneLineBasicStr(src: string, pos: number): [number, string] {
  return parseBasicStr(src, pos + 1, false)
}

function parseArray(src: string, pos: number): [number, Py[]] {
  pos += 1
  const array: Py[] = []
  pos = skipCommentsAndArrayWs(src, pos)
  if (src.startsWith(']', pos)) return [pos + 1, array]
  for (;;) {
    let value: Py
    ;[pos, value] = parseValue(src, pos)
    array.push(value)
    pos = skipCommentsAndArrayWs(src, pos)
    const c = src.slice(pos, pos + 1)
    if (c === ']') return [pos + 1, array]
    if (c !== ',') throw new TOMLDecodeError('Unclosed array', src, pos)
    pos += 1
    pos = skipCommentsAndArrayWs(src, pos)
    if (src.startsWith(']', pos)) return [pos + 1, array]
  }
}

function parseInlineTable(src: string, pos: number): [number, PyDict] {
  pos += 1
  const nested = new NestedDict()
  const flags = new Flags()
  pos = skipChars(src, pos, TOML_WS)
  if (src.startsWith('}', pos)) return [pos + 1, nested.dict]
  for (;;) {
    let key: Key
    let value: Py
    ;[pos, key, value] = parseKeyValuePair(src, pos)
    const parent = key.slice(0, -1)
    const stem = key[key.length - 1]!
    if (flags.is(key, FROZEN)) throw new TOMLDecodeError(`Cannot mutate immutable namespace ${reprTuple(key)}`, src, pos)
    let nest: PyDict
    try {
      nest = nested.getOrCreateNest(parent, false)
    } catch (error) {
      if (error instanceof KeyError) throw new TOMLDecodeError('Cannot overwrite a value', src, pos)
      throw error
    }
    if (nest.has(stem)) throw new TOMLDecodeError(`Duplicate inline table key ${reprString(stem)}`, src, pos)
    nest.set(stem, value)
    pos = skipChars(src, pos, TOML_WS)
    const c = src.slice(pos, pos + 1)
    if (c === '}') return [pos + 1, nested.dict]
    if (c !== ',') throw new TOMLDecodeError('Unclosed inline table', src, pos)
    if (value instanceof Map || Array.isArray(value)) flags.set(key, FROZEN, true)
    pos += 1
    pos = skipChars(src, pos, TOML_WS)
  }
}

function parseBasicStrEscape(src: string, pos: number, multiline: boolean): [number, string] {
  const escapeId = src.slice(pos, pos + 2)
  pos += 2
  if (multiline && (escapeId === '\\ ' || escapeId === '\\\t' || escapeId === '\\\n')) {
    if (escapeId !== '\\\n') {
      pos = skipChars(src, pos, TOML_WS)
      const char = src[pos]
      if (char === undefined) return [pos, '']
      if (char !== '\n') throw new TOMLDecodeError("Unescaped '\\' in a string", src, pos)
      pos += 1
    }
    pos = skipChars(src, pos, TOML_WS_AND_NEWLINE)
    return [pos, '']
  }
  if (escapeId === '\\u') return parseHexChar(src, pos, 4)
  if (escapeId === '\\U') return parseHexChar(src, pos, 8)
  const replacement = BASIC_STR_ESCAPE_REPLACEMENTS[escapeId]
  if (replacement === undefined) throw new TOMLDecodeError("Unescaped '\\' in a string", src, pos)
  return [pos, replacement]
}

function parseHexChar(src: string, pos: number, length: number): [number, string] {
  const hex = src.slice(pos, pos + length)
  if (hex.length !== length || ![...hex].every((c) => HEXDIGIT_CHARS.has(c))) {
    throw new TOMLDecodeError('Invalid hex value', src, pos)
  }
  pos += length
  const code = parseInt(hex, 16)
  if (!(code <= 55295 || (code >= 57344 && code <= 1114111))) {
    throw new TOMLDecodeError('Escaped character is not a Unicode scalar value', src, pos)
  }
  return [pos, String.fromCodePoint(code)]
}

function parseLiteralStr(src: string, pos: number): [number, string] {
  pos += 1
  const start = pos
  pos = skipUntil(src, pos, "'", ILLEGAL_LITERAL_STR_CHARS, true)
  return [pos + 1, src.slice(start, pos)]
}

function parseMultilineStr(src: string, pos: number, literal: boolean): [number, string] {
  pos += 3
  if (src.startsWith('\n', pos)) pos += 1
  let delim: string
  let result: string
  if (literal) {
    delim = "'"
    const end = skipUntil(src, pos, "'''", ILLEGAL_MULTILINE_LITERAL_STR_CHARS, true)
    result = src.slice(pos, end)
    pos = end + 3
  } else {
    delim = '"'
    ;[pos, result] = parseBasicStr(src, pos, true)
  }
  if (!src.startsWith(delim, pos)) return [pos, result]
  pos += 1
  if (!src.startsWith(delim, pos)) return [pos, result + delim]
  pos += 1
  return [pos, result + delim + delim]
}

function parseBasicStr(src: string, pos: number, multiline: boolean): [number, string] {
  const errorOn = multiline ? ILLEGAL_MULTILINE_BASIC_STR_CHARS : ILLEGAL_BASIC_STR_CHARS
  let result = ''
  let start = pos
  for (;;) {
    const char = src[pos]
    if (char === undefined) throw new TOMLDecodeError('Unterminated string', src, pos)
    if (char === '"') {
      if (!multiline) return [pos + 1, result + src.slice(start, pos)]
      if (src.startsWith('"""', pos)) return [pos + 3, result + src.slice(start, pos)]
      pos += 1
      continue
    }
    if (char === '\\') {
      result += src.slice(start, pos)
      let escaped: string
      ;[pos, escaped] = parseBasicStrEscape(src, pos, multiline)
      result += escaped
      start = pos
      continue
    }
    if (errorOn.has(char)) throw new TOMLDecodeError(`Illegal character ${reprString(char)}`, src, pos)
    pos += 1
  }
}

function parseValue(src: string, pos: number): [number, Py] {
  const char = src[pos]
  if (char === '"') {
    if (src.startsWith('"""', pos)) return parseMultilineStr(src, pos, false)
    return parseOneLineBasicStr(src, pos)
  }
  if (char === "'") {
    if (src.startsWith("'''", pos)) return parseMultilineStr(src, pos, true)
    return parseLiteralStr(src, pos)
  }
  if (char === 't' && src.startsWith('true', pos)) return [pos + 4, true]
  if (char === 'f' && src.startsWith('false', pos)) return [pos + 5, false]
  if (char === '[') return parseArray(src, pos)
  if (char === '{') return parseInlineTable(src, pos)
  const datetime = match(RE_DATETIME, src, pos)
  if (datetime) {
    const value = toDatetime(datetime)
    if (value === null) throw new TOMLDecodeError('Invalid date or datetime', src, pos)
    return [pos + datetime[0].length, value]
  }
  const localtime = match(RE_LOCALTIME, src, pos)
  if (localtime) return [pos + localtime[0].length, toTime(localtime.slice(1, 5))]
  const number = match(RE_NUMBER, src, pos)
  if (number) return [pos + number[0].length, toNumber(number)]
  const three = src.slice(pos, pos + 3)
  if (three === 'inf' || three === 'nan') return [pos + 3, special(three)]
  const four = src.slice(pos, pos + 4)
  if (['-inf', '+inf', '-nan', '+nan'].includes(four)) return [pos + 4, special(four)]
  throw new TOMLDecodeError('Invalid value', src, pos)
}

function special(text: string): number {
  if (text.endsWith('nan')) return NaN
  return text.startsWith('-') ? -Infinity : Infinity
}

function toNumber(found: RegExpExecArray): bigint | number {
  const text = found[0].replaceAll('_', '')
  if (found[1]) return Number(text)
  const negative = text.startsWith('-')
  const digits = text.replace(/^[+-]/, '')
  const value = BigInt(digits)
  return negative ? -value : value
}

function toTime(parts: Array<string | undefined>): PyTime {
  const [hour, minute, second, micros] = parts
  return new PyTime(Number(hour), Number(minute), Number(second), micros ? Number(micros.padEnd(6, '0')) : 0)
}

const leap = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** match_to_datetime: a date or a datetime, or null where Python's date() refuses it. */
function toDatetime(found: RegExpExecArray): PyDate | PyDateTime | null {
  const [, yearText, monthText, dayText, hour, minute, second, micros, zulu, sign, offsetHour, offsetMinute] = found
  const year = Number(yearText)
  const month = Number(monthText)
  const day = Number(dayText)
  if (year < 1 || day > (month === 2 && leap(year) ? 29 : DAYS[month - 1]!)) return null
  const date = new PyDate(year, month, day)
  if (hour === undefined) return date
  const time = toTime([hour, minute, second, micros])
  let offset: number | null = null
  if (sign) offset = (sign === '+' ? 1 : -1) * (Number(offsetHour) * 60 + Number(offsetMinute))
  else if (zulu) offset = 0
  return new PyDateTime(date, time, offset)
}

