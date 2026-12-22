/**
 * The bits of Python the pages are written with, so that they come out as ReelForge writes them:
 * `f"{x:g}"`, `textwrap.indent` and `dedent`, `html.escape`, `json.dumps` with its separators and
 * `fnmatch` for `shutil.ignore_patterns`.
 */

import { py } from '@social-forge/project'
import { general, repr } from '@social-forge/pyformat'
import type { Num } from '@social-forge/models'

/** f"{x:g}" of an int (a bigint) or a float. */
export const g = (value: Num): string => general(Number(value))

const isSpace = (line: string): boolean => line.length > 0 && py.strip(line) === ''

/** textwrap.indent(text, prefix): the prefix on every line that is not only whitespace. */
export function indent(text: string, prefix: string): string {
  return py
    .splitlinesKeep(text)
    .map((line) => (isSpace(line) ? line : prefix + line))
    .join('')
}

/** textwrap.dedent(text): the common leading whitespace of the lines removed, blank lines
 * emptied. */
export function dedent(text: string): string {
  const lines = text.split('\n')
  const filled = lines.filter((line) => line && !isSpace(line))
  let margin = 0
  if (filled.length) {
    const sorted = [...filled].sort((a, b) => py.compare(a, b))
    const [l1, l2] = [sorted[0]!, sorted[sorted.length - 1]!]
    for (margin = 0; margin < l1.length; margin++) {
      const c = l1[margin]!
      if (c !== l2[margin] || (c !== ' ' && c !== '\t')) break
    }
    // Python's loop leaves `margin` on the last index when it never breaks.
    if (margin === l1.length && l1.length) margin = l1.length - 1
  }
  return lines.map((line) => (isSpace(line) ? '' : line.slice(margin))).join('\n')
}

/** html.escape(text, quote) */
export function escape(text: string, quote = true): string {
  let found = text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  if (quote) found = found.replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
  return found
}

/** json.dumps(value, separators=(",", ":")) (ensure_ascii, as Python's default). */
export function compact(value: py.Json): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'string') return py.jsonString(value, true)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'bigint') return value.toString()
  if (typeof value === 'number') return Number.isFinite(value) ? repr(value) : py.dumps(value)
  if (Array.isArray(value)) return `[${value.map(compact).join(',')}]`
  const entries = value instanceof Map ? [...value] : Object.entries(value)
  return `{${entries.map(([key, item]) => `${py.jsonString(key as string, true)}:${compact(item as py.Json)}`).join(',')}}`
}

/** fnmatch.fnmatchcase(name, pattern) for the patterns of shutil.ignore_patterns (`*`, `?`, and
 * the rest literal; case-sensitive, as fnmatch is on macOS and Linux). */
export function fnmatch(name: string, pattern: string): boolean {
  const source = [...pattern].map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('')
  return new RegExp(`^${source}$`, 's').test(name)
}

/** str.replace with a function, for a regex replacement that must not read `$` in the text. */
export function sub(pattern: RegExp, source: string, replace: (match: RegExpExecArray) => string, count = 0): string {
  const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'
  const global = new RegExp(pattern.source, flags)
  let out = ''
  let last = 0
  let done = 0
  for (let match = global.exec(source); match; match = global.exec(source)) {
    out += source.slice(last, match.index) + replace(match)
    last = match.index + match[0].length
    if (match[0].length === 0) global.lastIndex++
    if (count && ++done >= count) break
  }
  return out + source.slice(last)
}

/** str.replace(old, new, 1) */
export function replaceOnce(source: string, old: string, value: string): string {
  const at = source.indexOf(old)
  return at < 0 ? source : source.slice(0, at) + value + source.slice(at + old.length)
}
