import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** A folder to check for broken links, and how the configuration names it. */
export interface LinkFolder {
  label: string
  dir: string
}

/**
 * The symbolic links that point to nothing, among the entries of each folder
 * and of its subfolders (one level down), as `<label>/<name>` paths. A missing
 * folder has none. Only reads.
 */
export async function brokenLinks(folders: LinkFolder[]): Promise<string[]> {
  const broken: string[] = []
  for (const folder of folders) {
    const top = await entries(folder.dir)
    for (const entry of top) {
      if (entry.isSymbolicLink() && !(await exists(join(folder.dir, entry.name)))) broken.push(`${folder.label}/${entry.name}`)
    }
    for (const entry of top) {
      if (!entry.isDirectory()) continue
      for (const inner of await entries(join(folder.dir, entry.name))) {
        const path = join(folder.dir, entry.name, inner.name)
        if (inner.isSymbolicLink() && !(await exists(path))) broken.push(`${folder.label}/${entry.name}/${inner.name}`)
      }
    }
  }
  return broken
}

async function entries(dir: string) {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((entry) => !entry.name.startsWith('.')).sort((a, b) => a.name.localeCompare(b.name))
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return []
    throw error
  }
}

/** Whether a path resolves (a link is followed). */
async function exists(path: string): Promise<boolean> {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}
