/**
 * The preview image of a candidate: the first still ReelForge renders for a
 * post, `<renders>/<id>/post-1.jpg` (the first carousel slide), else
 * `<renders>/<id>/image.jpg`. Only these two names, inside the renders folder,
 * are ever served. Reads only.
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { POST_ID_PATTERN } from '../project'

const PREVIEW_FILES = ['post-1.jpg', 'image.jpg'] as const

/** The URL the web app loads a candidate's preview from. */
export function previewUrl(id: string): string {
  return `/api/candidates/${encodeURIComponent(id)}/preview`
}

/**
 * The preview file of the post `id` in the renders folder, or undefined. An
 * id that is not one folder name (`..`, a `/`, a hidden name) finds nothing.
 */
export async function findPreview(rendersDir: string, id: string): Promise<string | undefined> {
  if (!POST_ID_PATTERN.test(id)) return undefined
  for (const name of PREVIEW_FILES) {
    const path = join(rendersDir, id, name)
    try {
      if ((await stat(path)).isFile()) return path
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error
    }
  }
  return undefined
}
