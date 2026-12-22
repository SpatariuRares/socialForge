/**
 * The paths as Python's pathlib writes and resolves them (POSIX), for the lines and the JSON that
 * name files: `Path(a) / b` (an absolute b starts over; «.» parts, repeated and trailing «/» go;
 * «..» stays), `resolve()` (symbolic links of what exists, «..» of the rest), `name`, `parent`,
 * `relative_to` and `is_relative_to`, and `read_text()` with its universal newlines.
 */

import { readFileSync, realpathSync, statSync } from 'node:fs'
import { compare } from './py.ts'

/** PurePosixPath(path) written back: the normalized string. */
export function normal(path: string): string {
  if (path === '') return '.'
  const absolute = path.startsWith('/')
  // Two leading slashes stay two, three or more become one (POSIX).
  const root = absolute ? (path.startsWith('//') && !path.startsWith('///') ? '//' : '/') : ''
  const parts = path.split('/').filter((part) => part !== '' && part !== '.')
  const joined = root + parts.join('/')
  return joined === '' ? '.' : joined
}

/** Path(base) / part / …: an absolute part starts over. */
export function join(base: string, ...parts: string[]): string {
  let path = base
  for (const part of parts) path = part.startsWith('/') ? part : path === '' || path === '.' ? part : `${path}/${part}`
  return normal(path)
}

/** Path(path).parts */
export function parts(path: string): string[] {
  const found = normal(path)
  if (found === '.') return []
  const root = found.startsWith('//') ? '//' : found.startsWith('/') ? '/' : ''
  const rest = found.slice(root.length).split('/').filter(Boolean)
  return root ? [root, ...rest] : rest
}

/** Path(path).name */
export function name(path: string): string {
  const all = parts(path)
  const last = all[all.length - 1] ?? ''
  return last.startsWith('/') ? '' : last
}

/** Path(path).parent */
export function parent(path: string): string {
  const all = parts(path)
  if (all.length === 0) return '.'
  if (all.length === 1) return all[0]!.startsWith('/') ? all[0]! : '.'
  const [first, ...rest] = all
  const kept = rest.slice(0, -1)
  if (first!.startsWith('/')) return first + kept.join('/')
  return [first, ...kept].join('/')
}

/** Path(path).parents, nearest first. */
export function parents(path: string): string[] {
  const found: string[] = []
  let current = normal(path)
  for (;;) {
    const up = parent(current)
    if (up === current) return found
    found.push(up)
    current = up
  }
}

/** Path(path).is_absolute() */
export const isAbsolute = (path: string): boolean => path.startsWith('/')

/** Path(path).resolve(), from the folder `cwd` for a relative path. */
export function resolve(path: string, cwd: string): string {
  let rest = parts(isAbsolute(path) ? path : join(cwd, path))
  const root = rest[0]!
  rest = rest.slice(1)
  let done = root === '//' ? '//' : '/'
  for (let i = 0; i < rest.length; i++) {
    const part = rest[i]!
    if (part === '..') {
      done = parent(done)
      continue
    }
    const next = done.endsWith('/') ? done + part : `${done}/${part}`
    try {
      done = realpathSync(next)
    } catch {
      // What does not exist is joined as written, its «..» lexically.
      let found = next
      for (const later of rest.slice(i + 1)) found = later === '..' ? parent(found) : join(found, later)
      return found
    }
  }
  return done
}

/** Path(path).relative_to(base), or null when `path` is not inside `base`. */
export function relativeTo(path: string, base: string): string | null {
  const inner = parts(path)
  const outer = parts(base)
  if (outer.length > inner.length || outer.some((part, i) => part !== inner[i])) return null
  return inner.slice(outer.length).join('/') || '.'
}

/** Path(path).is_relative_to(base) */
export const isRelativeTo = (path: string, base: string): boolean => relativeTo(path, base) !== null

/** Path(path).is_file() */
export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** Path(path).is_dir() */
export function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** Path(path).exists() */
export function exists(path: string): boolean {
  try {
    statSync(path)
    return true
  } catch {
    return false
  }
}

/** Path(path).read_text(): UTF-8, with "\r\n" and "\r" read as "\n". */
export function readText(path: string): string {
  return readFileSync(path, 'utf8').replace(/\r\n?/g, '\n')
}

/** Path.__lt__: by their parts, so «a/b» comes before «a-b». */
export function comparePaths(a: string, b: string): number {
  const left = parts(a)
  const right = parts(b)
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return compare(left[i]!, right[i]!)
  }
  return left.length - right.length
}
