/**
 * The preview image of a post, shared by the calendar posts and the
 * candidates: the first still ReelForge renders for a post,
 * `<renders>/<post folder>/post-1.jpg` (the first carousel slide), else
 * `<renders>/<post folder>/image.jpg`. Only these two names, inside the
 * renders folder, are ever served. Reads only.
 */
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { folderNames, parseCalendarId } from '../../shared/postIdentity'
import { POST_ID_PATTERN } from './project'

const PREVIEW_FILES = ['post-1.jpg', 'image.jpg'] as const

/**
 * The URL the web app loads the preview of a post or a candidate from, by its
 * id. `apiBase` is the profile's API (`/api/p/<profile>`), `/api` by default.
 */
export function previewUrl(id: string, apiBase = '/api'): string {
  return `${apiBase}/preview?id=${encodeURIComponent(id)}`
}

/**
 * The preview file of a post, or undefined. `id` is the calendar id
 * of a post folder or a bare post id (a candidate); a queue item's finds nothing. The post folder is the
 * last segment of `cf`, tried as is and then as its `<id>` without the
 * `YYYY-MM-DD-` date, since the renders folder names posts by id. A name that
 * is not one folder name (`..`, a `\`, a hidden name) finds nothing.
 */
export async function findPreview(rendersDir: string | undefined, id: string): Promise<string | undefined> {
  if (!rendersDir) return undefined
  const parsed = parseCalendarId(id)
  if (parsed?.source === 'queue') return undefined
  const names = folderNames(parsed?.cf ?? id).filter((name) => POST_ID_PATTERN.test(name))
  for (const name of names) {
    // The folder's own names, compared exactly: a case-insensitive disk would also open `POST-1.JPG`, which scheduling refuses.
    const entries = await readdir(join(rendersDir, name)).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return [] as string[]
      throw error
    })
    for (const file of PREVIEW_FILES) {
      if (!entries.includes(file)) continue
      const path = join(rendersDir, name, file)
      if (await stat(path).then((info) => info.isFile(), () => false)) return path
    }
  }
  return undefined
}
