/**
 * The render links of `.reelforge-renders/<id>`: ReelForge writes a relative
 * symbolic link to the post's delivery folder. Windows lets an ordinary user
 * create a symbolic link only with Developer Mode on, so there a link may be a
 * junction instead, which always stores an absolute target. An absolute target
 * is followed only when its real path is inside the trusted folders.
 */
import { randomUUID } from 'node:crypto'
import { lstat, readlink, rename, rm, symlink } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { realPathInside } from '../../fs'

/**
 * The folder a render link points at, or undefined: when `link` is not a link,
 * or is an absolute link (a junction) whose real path is outside `roots`.
 */
export async function readRenderLink(link: string, roots: string[]): Promise<string | undefined> {
  const info = await lstat(link).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
    return undefined
  })
  if (!info?.isSymbolicLink()) return undefined
  const target = await readlink(link)
  if (isAbsolute(target) && !(await realPathInside(link, roots))) return undefined
  return resolve(dirname(link), target)
}

export interface LinkOperations {
  symlink: typeof symlink
  rename: typeof rename
}

const system: LinkOperations = { symlink, rename }

/** Errors of a system that refuses an operation on links (Windows): a symbolic link without the privilege, a rename over a folder link. */
const refused = (error: unknown) => ['EPERM', 'EACCES', 'EISDIR', 'EEXIST', 'ENOTEMPTY'].includes((error as NodeJS.ErrnoException).code ?? '')

/**
 * Point the render link `path` at the folder `target`: a relative symbolic
 * link, else, when the system refuses one, a junction (absolute). The new link
 * is made next to the old one and renamed over it; where a rename cannot
 * replace a folder link (Windows) the old link is set aside first and put back
 * if the rename fails. `temporary` collects the paths to remove on a rollback.
 */
export async function replaceRenderLink(
  path: string,
  target: string,
  temporary: Set<string>,
  operations: LinkOperations = system,
): Promise<void> {
  const temp = join(dirname(path), `.${randomUUID()}.tmp`)
  try {
    await operations.symlink(relative(dirname(path), target), temp, 'dir')
  } catch (error) {
    if (!refused(error)) throw error
    await operations.symlink(target, temp, 'junction')
  }
  temporary.add(temp)
  try {
    await operations.rename(temp, path)
  } catch (error) {
    if (!refused(error)) throw error
    const aside = join(dirname(path), `.${randomUUID()}.old`)
    await operations.rename(path, aside)
    try {
      await operations.rename(temp, path)
    } catch (second) {
      await operations.rename(aside, path)
      throw second
    }
    await rm(aside, { force: true })
  }
  temporary.delete(temp)
}
