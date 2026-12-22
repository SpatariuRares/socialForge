/**
 * Python's json.loads (Lib/json/decoder.py and scanner.py, the pure-Python scanner), step for
 * step: an integer is a bigint and a float a number, objects are ordered Maps, NaN and Infinity
 * are read, and a text that is not JSON stops with Python's own line ("Expecting value: line 1
 * column 1 (char 0)"), positions in code points. ReelForge reads the answers of init, the catalog
 * of the Three.js models and the fit files of the presenter with it.
 */

import type { Py, PyDict } from './py.ts'

/** A text that is not JSON: `str(error)` is Python's line. */
export class JSONDecodeError extends Error {
  readonly msg: string
  constructor(
    msg: string,
    doc: string,
    pos: number,
  ) {
    const before = doc.slice(0, pos)
    const lineno = before.split('\n').length
    const colno = [...before.slice(before.lastIndexOf('\n') + 1)].length + 1
    super(`${msg}: line ${lineno} column ${colno} (char ${[...before].length})`)
    this.msg = msg
    this.name = 'JSONDecodeError'
  }
}

/** Raised by scanOnce where Python raises StopIteration(idx). */
class Stop {
  readonly idx: number
  constructor(idx: number) {
    this.idx = idx
  }
}

const WS = ' \t\n\r'
const NUMBER = /(-?(?:0|[1-9][0-9]*))(\.[0-9]+)?([eE][-+]?[0-9]+)?/y
const BACKSLASH: Record<string, string> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }

function skipWs(s: string, end: number): number {
  return skip(s, end)
}

/** json.loads(s) */
export function loads(s: string): Py {
  if (s.startsWith('\ufeff')) throw new JSONDecodeError('Unexpected UTF-8 BOM (decode using utf-8-sig)', s, 0)
  let obj: Py
  let end: number
  try {
    ;[obj, end] = scanOnce(s, skipWs(s, 0))
  } catch (error) {
    if (error instanceof Stop) throw new JSONDecodeError('Expecting value', s, error.idx)
    throw error
  }
  end = skipWs(s, end)
  if (end !== s.length) throw new JSONDecodeError('Extra data', s, end)
  return obj
}

function scanOnce(s: string, idx: number): [Py, number] {
  const next = s[idx]
  if (next === undefined) throw new Stop(idx)
  if (next === '"') return scanString(s, idx + 1)
  if (next === '{') return parseObject(s, idx + 1)
  if (next === '[') return parseArray(s, idx + 1)
  if (next === 'n' && s.startsWith('null', idx)) return [null, idx + 4]
  if (next === 't' && s.startsWith('true', idx)) return [true, idx + 4]
  if (next === 'f' && s.startsWith('false', idx)) return [false, idx + 5]
  NUMBER.lastIndex = idx
  const number = NUMBER.exec(s)
  if (number) {
    const [text, integer, frac, exp] = number
    return [frac || exp ? Number(text) : BigInt(integer!), idx + text.length]
  }
  if (next === 'N' && s.startsWith('NaN', idx)) return [NaN, idx + 3]
  if (next === 'I' && s.startsWith('Infinity', idx)) return [Infinity, idx + 8]
  if (next === '-' && s.startsWith('-Infinity', idx)) return [-Infinity, idx + 9]
  throw new Stop(idx)
}

// The C scanner of _json (the one json.loads uses), whose lines and positions differ from the
// pure-Python one in a few places: "Invalid \\escape" without the character, "Invalid control
// character at" without it either.

function scanString(s: string, end: number): [string, number] {
  let out = ''
  const begin = end - 1
  const len = s.length
  let next = end
  for (;;) {
    let c = ''
    for (next = end; next < len; next++) {
      c = s[next]!
      if (c === '"' || c === '\\') break
      if (c.charCodeAt(0) <= 0x1f) throw new JSONDecodeError('Invalid control character at', s, next)
    }
    if (!(c === '"' || c === '\\') || next >= len) throw new JSONDecodeError('Unterminated string starting at', s, begin)
    out += s.slice(end, next)
    next++
    if (c === '"') {
      end = next
      break
    }
    if (next === len) throw new JSONDecodeError('Unterminated string starting at', s, begin)
    c = s[next]!
    if (c !== 'u') {
      end = next + 1
      const found = BACKSLASH[c]
      if (found === undefined) throw new JSONDecodeError('Invalid \\escape', s, end - 2)
      out += found
    } else {
      next++
      end = next + 4
      if (end >= len) throw new JSONDecodeError('Invalid \\uXXXX escape', s, next - 1)
      let code = hex(s, next, end)
      next = end
      if (code >= 0xd800 && code <= 0xdbff && end + 6 < len && s[next] === '\\' && s[next + 1] === 'u') {
        const low = hex(s, next + 2, next + 6)
        if (low >= 0xdc00 && low <= 0xdfff) {
          code = 0x10000 + (((code - 0xd800) << 10) | (low - 0xdc00))
          end += 6
        }
      }
      out += String.fromCodePoint(code)
    }
  }
  return [out, end]
}

function hex(s: string, from: number, to: number): number {
  const digits = s.slice(from, to)
  if (!/^[0-9A-Fa-f]{4}$/.test(digits)) throw new JSONDecodeError('Invalid \\uXXXX escape', s, to - 5)
  return parseInt(digits, 16)
}

function value(s: string, end: number): [Py, number] {
  return scanOnce(s, end)
}

function skip(s: string, idx: number): number {
  while (idx < s.length && WS.includes(s[idx]!)) idx++
  return idx
}

function parseObject(s: string, idx: number): [PyDict, number] {
  const pairs: PyDict = new Map()
  idx = skip(s, idx)
  if (idx >= s.length || s[idx] !== '}') {
    for (;;) {
      if (idx >= s.length || s[idx] !== '"') throw new JSONDecodeError('Expecting property name enclosed in double quotes', s, idx)
      let key: string
      ;[key, idx] = scanString(s, idx + 1)
      idx = skip(s, idx)
      if (idx >= s.length || s[idx] !== ':') throw new JSONDecodeError("Expecting ':' delimiter", s, idx)
      idx = skip(s, idx + 1)
      let item: Py
      ;[item, idx] = value(s, idx)
      // dict(pairs): a key given twice keeps its first place and its last value.
      pairs.set(key, item)
      idx = skip(s, idx)
      if (idx < s.length && s[idx] === '}') break
      if (idx >= s.length || s[idx] !== ',') throw new JSONDecodeError("Expecting ',' delimiter", s, idx)
      const comma = idx
      idx = skip(s, idx + 1)
      if (idx < s.length && s[idx] === '}') throw new JSONDecodeError('Illegal trailing comma before end of object', s, comma)
    }
  }
  return [pairs, idx + 1]
}

function parseArray(s: string, idx: number): [Py[], number] {
  const values: Py[] = []
  idx = skip(s, idx)
  if (idx >= s.length || s[idx] !== ']') {
    for (;;) {
      let item: Py
      ;[item, idx] = value(s, idx)
      values.push(item)
      idx = skip(s, idx)
      if (idx < s.length && s[idx] === ']') break
      if (idx >= s.length || s[idx] !== ',') throw new JSONDecodeError("Expecting ',' delimiter", s, idx)
      const comma = idx
      idx = skip(s, idx + 1)
      if (idx < s.length && s[idx] === ']') throw new JSONDecodeError('Illegal trailing comma before end of array', s, comma)
    }
  }
  return [values, idx + 1]
}
