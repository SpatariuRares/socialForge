/**
 * File reads shared by the sources. Every source only reads: nothing here
 * writes, moves or renames a file. A missing file or folder is an ordinary
 * answer (undefined), any other error is thrown.
 */
import { readdir, readFile } from 'node:fs/promises'

const isMissing = (error: unknown) => {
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
