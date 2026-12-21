import { randomUUID } from 'node:crypto'
import { lstat, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { readDatePrefix, undatedId } from '../checks'
import { POST_ID_PATTERN } from '../project'
import { readRenderLink, replaceRenderLink } from './renderLink'

export interface MoveDeliveryInput {
  sourceRoot: string
  sourceName: string
  targetRoot: string
  targetName: string
  rendersDir?: string
  contentId: string
}

const METADATA = ['handoff.json', 'delivery.json'] as const

/**
 * Moves one local delivery and rebases only exact path values in its metadata.
 * The target name is dated (`YYYY-MM-DD-<id>`), or the bare id for a delivery going back to its drafts folder.
 */
export async function moveDelivery(input: MoveDeliveryInput): Promise<void> {
  const { sourceRoot, sourceName, targetRoot, targetName, rendersDir, contentId } = input
  const matches = sourceName === contentId || sourceName === 'senza-data-' + contentId || undatedId(sourceName) === contentId
  const prefix = readDatePrefix(targetName)
  const undated = targetName === contentId
  if (!POST_ID_PATTERN.test(contentId) || !matches || (!undated && (prefix.status !== 'dated' || prefix.id !== contentId))) {
    throw new Error('Invalid delivery identity or folder name')
  }
  for (const root of [sourceRoot, targetRoot, ...(rendersDir ? [rendersDir] : [])]) await requireDirectory(root)
  const source = join(sourceRoot, sourceName)
  const target = join(targetRoot, targetName)
  await requireDirectory(source)
  if (source === target) return
  if (await exists(target)) throw new Error('Destination already exists')

  const metadata = new Map<string, { before: string; after: string }>()
  for (const name of METADATA) {
    const path = join(source, name)
    if (!(await exists(path))) continue
    const info = await lstat(path)
    if (!info.isFile()) throw new Error('Delivery metadata must be a regular file')
    const before = await readFile(path, 'utf8')
    let value: unknown
    try { value = JSON.parse(before) } catch { throw new Error('Delivery metadata is invalid') }
    const rebased = rebase(value, source, target)
    if (JSON.stringify(rebased) === JSON.stringify(value)) continue
    const after = JSON.stringify(rebased, null, 2) + '\n'
    metadata.set(name, { before, after })
  }

  let linkPath: string | undefined
  if (rendersDir) {
    const candidate = join(rendersDir, contentId)
    if (await exists(candidate)) {
      if (!(await lstat(candidate)).isSymbolicLink()) throw new Error('Render entry is not a symbolic link')
      // A relative link, or a junction (absolute) whose real path is the delivery itself.
      const linked = await readRenderLink(candidate, [sourceRoot])
      if (linked === undefined || (linked !== source && !(await sameRealPath(linked, source)))) {
        throw new Error('Render link does not match the delivery')
      }
      linkPath = candidate
    }
  }

  await rename(source, target)
  const written: string[] = []
  const temporary = new Set<string>()
  try {
    for (const [name, content] of metadata) {
      const path = join(target, name)
      await atomicReplace(path, content.after, temporary)
      written.push(name)
    }
    if (linkPath) await replaceRenderLink(linkPath, target, temporary)
  } catch (error) {
    await Promise.all([...temporary].map((path) => rm(path, { force: true })))
    for (const name of written) await atomicReplace(join(target, name), metadata.get(name)!.before, temporary)
    await rename(target, source)
    throw error
  }
}

function rebase(value: unknown, from: string, to: string, pathValue = false): unknown {
  if (typeof value === 'string' && pathValue) {
    if (value === from) return to
    if (value.startsWith(from + '/') || value.startsWith(from + '\\')) return to + value.slice(from.length)
    return value
  }
  if (Array.isArray(value)) return value.map((entry) => rebase(entry, from, to, pathValue))
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => {
      const pathField = /(?:^|_)(?:paths?|folder|directory|dir|files?|preview|archive)$/i.test(key)
      return [key, rebase(entry, from, to, pathField)]
    }))
  }
  return value
}

async function atomicReplace(path: string, contents: string, temporary: Set<string>): Promise<void> {
  const temp = join(dirname(path), `.${randomUUID()}.tmp`)
  const mode = (await lstat(path)).mode & 0o777
  await writeFile(temp, contents, { flag: 'wx', mode })
  temporary.add(temp)
  await rename(temp, path)
  temporary.delete(temp)
}

async function sameRealPath(a: string, b: string): Promise<boolean> {
  const [left, right] = await Promise.all([realpath(a).catch(() => undefined), realpath(b).catch(() => undefined)])
  return left !== undefined && left === right
}

async function requireDirectory(path: string): Promise<void> {
  const info = await lstat(path)
  if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Configured path is not a regular directory')
}

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}
