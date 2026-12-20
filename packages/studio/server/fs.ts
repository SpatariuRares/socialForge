/**
 * File reads shared by the sources. Every source only reads: nothing here
 * writes, moves or renames a file. A missing file or folder is an ordinary
 * answer (undefined), any other error is thrown.
 */
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import path, { join } from 'node:path'

export const isMissing = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException).code
  return code === 'ENOENT' || code === 'EISDIR'
}

/** A file's text; undefined when it does not exist (or is a folder). */
export async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

/** Parse a JSON file; undefined when it does not exist, or is not valid JSON (with a warning). */
export async function readJson(path: string): Promise<unknown> {
  const text = await readText(path)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    console.warn(`Skipping ${path}: not valid JSON`)
    return undefined
  }
}

/**
 * The names of a folder's entries that are not hidden (`.` first), sorted:
 * its folders, or its files with `{ files: true }`. Undefined when the
 * folder does not exist.
 */
export async function listNames(dir: string, options: { files?: boolean } = {}): Promise<string[] | undefined> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  return entries
    .filter((entry) => !entry.name.startsWith('.') && (options.files ? entry.isFile() : entry.isDirectory()))
    .map((entry) => entry.name)
    .sort()
}

/**
 * The folders of a folder that are not hidden, sorted, following symbolic
 * links: a link to a folder counts as a folder, a link whose target does not
 * exist is left out. Undefined when the folder does not exist.
 */
export async function listFolders(dir: string): Promise<string[] | undefined> {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  const names: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory()) names.push(entry.name)
    else if (entry.isSymbolicLink()) {
      try {
        if ((await stat(join(dir, entry.name))).isDirectory()) names.push(entry.name)
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      }
    }
  }
  return names.sort()
}

/**
 * Whether the real path of `path`, symbolic links followed, is inside the
 * real path of one of `roots`. False when `path` does not exist; a root that
 * does not exist contains nothing.
 */
export async function realPathInside(file: string, roots: string[]): Promise<boolean> {
  const real = async (entry: string) => realpath(entry).catch(() => undefined)
  const [target, ...realRoots] = await Promise.all([real(file), ...roots.map(real)])
  return target !== undefined && realRoots.some((root) => root !== undefined && isInside(root, target))
}

/**
 * Whether `target` is strictly under `root`, both absolute: by the relative
 * path between them, so a drive root (`C:\`) or `/` works and another drive
 * never does. `paths` is `node:path` of the system, or `path.win32` in tests.
 */
export function isInside(root: string, target: string, paths: typeof path.win32 = path): boolean {
  const rel = paths.relative(root, target)
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + paths.sep) && !paths.isAbsolute(rel)
}
