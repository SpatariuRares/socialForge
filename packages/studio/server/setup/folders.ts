/**
 * The server-side folder picker: the folders inside one folder, under the
 * owner's home. A path outside home is listed only when the owner typed it.
 */
import { readdir, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import type { FolderListing } from '../../shared/setup'
import { isFolder } from './detect'

const MAX_FOLDERS = 500

export interface ListRequest {
  home: string
  /** Absolute; home when absent. */
  path?: string
  /** The owner typed the path: it may be outside home. */
  typed?: boolean
}

const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

const exists = async (path: string) => (await stat(path).catch(() => undefined)) !== undefined

export async function listFolders({ home, path, typed = false }: ListRequest): Promise<FolderListing> {
  if (path !== undefined && !isAbsolute(path)) throw new Error('Type an absolute path')
  const root = resolve(home)
  const folder = resolve(path ?? root)
  const outside = !inside(root, folder)
  if (outside && !typed) throw new Error('That folder is outside your home folder: type its path to open it')
  if (!(await isFolder(folder))) throw new Error(`Folder not found: ${folder}`)

  const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
  const folders: FolderListing['folders'] = []
  for (const entry of entries) {
    if (entry.name.startsWith('.') || folders.length >= MAX_FOLDERS) continue
    const child = join(folder, entry.name)
    if (!entry.isDirectory() && !(entry.isSymbolicLink() && (await isFolder(child)))) continue
    const project = (await isFolder(join(child, 'content'))) || (await exists(join(child, 'reelforge.toml')))
    folders.push({ name: entry.name, path: child, project })
  }
  folders.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  const listing: FolderListing = { path: folder, home: root, folders }
  // Home is the top of the picker; a typed folder outside it can still go up.
  if (folder !== root && folder !== dirname(folder)) listing.parent = dirname(folder)
  return listing
}
