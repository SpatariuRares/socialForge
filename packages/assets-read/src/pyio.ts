/**
 * Reading a text or JSON file with the errors Python raises, for the messages that quote them:
 * `str(OSError)`, `str(UnicodeDecodeError)` of a strict UTF-8 decode and `str(JSONDecodeError)`.
 */

import { readFileSync } from 'node:fs'
import { resolve as absolute } from 'node:path'
import { py, pyjson } from '@social-forge/project'

/** A Python exception, for the messages that quote it: `str(error)`. */
export class PyError extends Error {}

/** The first decoding error of `data` as UTF-8, as Python writes it; null when it decodes. */
export function utf8Error(data: Uint8Array): string | null {
  const fail = (start: number, end: number, reason: string): string =>
    end === start + 1
      ? `'utf-8' codec can't decode byte 0x${data[start]!.toString(16).padStart(2, '0')} in position ${start}: ${reason}`
      : `'utf-8' codec can't decode bytes in position ${start}-${end - 1}: ${reason}`
  for (let i = 0; i < data.length; ) {
    const byte = data[i]!
    if (byte < 0x80) {
      i++
      continue
    }
    let need: number
    let low = 0x80
    let high = 0xbf
    if (byte >= 0xc2 && byte <= 0xdf) need = 1
    else if (byte >= 0xe0 && byte <= 0xef) {
      need = 2
      if (byte === 0xe0) low = 0xa0
      if (byte === 0xed) high = 0x9f
    } else if (byte >= 0xf0 && byte <= 0xf4) {
      need = 3
      if (byte === 0xf0) low = 0x90
      if (byte === 0xf4) high = 0x8f
    } else return fail(i, i + 1, 'invalid start byte')
    for (let k = 1; k <= need; k++) {
      if (i + k >= data.length) return fail(i, data.length, 'unexpected end of data')
      const next = data[i + k]!
      const [from, to] = k === 1 ? [low, high] : [0x80, 0xbf]
      if (next < from || next > to) return fail(i, i + k, 'invalid continuation byte')
    }
    i += need + 1
  }
  return null
}

/** Path(file).read_text(): UTF-8, universal newlines; PyError with Python's line on an OSError
 * or a decoding error. */
export function readText(file: string, cwd: string): string {
  let data: Buffer
  try {
    data = readFileSync(absolute(cwd, file))
  } catch (error) {
    throw new PyError(py.oserror(error, file))
  }
  const problem = utf8Error(data)
  if (problem) throw new PyError(problem)
  return data.toString('utf8').replace(/\r\n?/g, '\n')
}

/** json.loads(Path(file).read_text()), with Python's errors as PyError. */
export function readJson(file: string, cwd: string): py.Py {
  const text = readText(file, cwd)
  try {
    return pyjson.loads(text)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new PyError(error.message)
    throw error
  }
}
