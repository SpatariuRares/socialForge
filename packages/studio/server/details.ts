/**
 * What the details panel shows of a post: its title, hook, the first line of
 * its caption and its preview image, read from the files of the post. Only
 * reads: nothing is moved or written.
 */
import { realpath } from 'node:fs/promises'
import { join, sep } from 'node:path'
import type { CalendarPost } from '../shared/calendar'
import type { CalendarSource } from './calendar'
import { postFolder, undatedId } from './checks'
import { readJson, readText } from './fs'
import type { PostState } from './project'

export interface PostDetailsOptions {
  /** The project's content folder, where each post keeps its copy.json. */
  contentDir?: string
  /** The state folder names, when the project renames them. */
  states?: Partial<Record<PostState, string>>
  /** The ReelForge renders folder, where the rendered images of each post live. */
  rendersDir?: string
  /** The scheduled folders named by date, by the label their `cf` starts with. */
  datedFolders?: { label: string; dir: string }[]
}

/** The images that show a post, in the renders folder of the post: the first slide of a carousel, else the image. */
const PREVIEW_FILES = ['post-1.jpg', 'post-1.png', 'image.jpg', 'image.png']

/** From layout.json: a folder name that can be a post id (no `/`, no `..`). */
const POST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/**
 * Wrap a calendar source so each post carries its title (`title`, else
 * `name` of copy.json), its hook, the first line of its caption and, when
 * the renders folder holds one, the URL of its preview image.
 *
 * copy.json is looked for in the post's own folder, then in the content
 * folder under the same post folder name (or its `<id>` without the date).
 * The caption comes from copy.json, else from `caption.txt` of the post's
 * own folder or of its renders folder.
 */
export function withPostDetails(source: CalendarSource, options: PostDetailsOptions): CalendarSource {
  const findPreview = previewFinder(options)
  return async () => {
    const data = await source()
    const posts = await Promise.all(data.posts.map((post) => addDetails(post, options, findPreview)))
    return { ...data, posts }
  }
}

async function addDetails(
  post: CalendarPost,
  options: PostDetailsOptions,
  findPreview: (id: string) => Promise<string | undefined>,
): Promise<CalendarPost> {
  const cfs = [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)].filter((cf) => cf !== '')
  const own = cfs.flatMap((cf) => ownFolder(cf, options) ?? [])
  const names = unique(cfs.flatMap((cf) => folderNames(cf)))
  const folders = unique([...own, ...names.flatMap((name) => contentFolders(name, options))])

  const copy = await firstOf(folders, async (folder) => asCopy(await readJson(join(folder, 'copy.json'))))
  const captionFolders = [...own, ...names.flatMap((name) => (options.rendersDir ? [join(options.rendersDir, name)] : []))]
  const caption =
    firstLine(copy?.caption) ?? (await firstOf(captionFolders, async (folder) => firstLine(await readText(join(folder, 'caption.txt')))))
  const preview = await findPreview(post.id)

  return {
    ...post,
    name: text(copy?.title) ?? text(copy?.name) ?? post.name,
    ...(text(copy?.hook) && { hook: text(copy?.hook) }),
    ...(caption && { caption }),
    ...(preview && { preview: `/api/preview?id=${encodeURIComponent(post.id)}` }),
  }
}

/**
 * Find the preview image of a post by its calendar id (`<cf>#<format>`) or
 * by a bare post id: `<renders>/<post folder>/post-1.jpg` (or `image.jpg`),
 * trying the folder name and then its `<id>` without the date. The file must
 * resolve, links followed, inside one of the configured folders; anything
 * else is undefined. Returns the absolute path, for the server only.
 */
export function previewFinder(options: PostDetailsOptions): (id: string) => Promise<string | undefined> {
  const roots = [options.rendersDir, options.contentDir, ...(options.datedFolders ?? []).map((folder) => folder.dir)].filter(
    (root): root is string => root !== undefined,
  )
  return async (id) => {
    if (!options.rendersDir) return undefined
    const cf = id.includes('#') ? id.slice(0, id.lastIndexOf('#')) : id
    for (const name of folderNames(cf)) {
      for (const file of PREVIEW_FILES) {
        const path = await realpathOrUndefined(join(options.rendersDir, name, file))
        if (path && (await insideAny(path, roots))) return path
      }
    }
    return undefined
  }
}

/** The post folder name of a `cf` and its `<id>` without the date, when they can be post ids. */
function folderNames(cf: string): string[] {
  const folder = postFolder(cf)
  return unique([folder, undatedId(folder) ?? folder]).filter((name) => POST_ID_PATTERN.test(name))
}

/** The folder a `cf` names on disk, when it starts with a state folder or a scheduled folder label. */
function ownFolder(cf: string, options: PostDetailsOptions): string | undefined {
  const name = postFolder(cf)
  if (!POST_ID_PATTERN.test(name)) return undefined
  const prefix = cf.slice(0, cf.length - name.length - 1)
  const dated = options.datedFolders?.find((folder) => folder.label === prefix)
  if (dated) return join(dated.dir, name)
  if (options.contentDir && stateFolders(options).includes(prefix)) return join(options.contentDir, prefix, name)
  return undefined
}

function contentFolders(name: string, options: PostDetailsOptions): string[] {
  const contentDir = options.contentDir
  return contentDir ? stateFolders(options).map((state) => join(contentDir, state, name)) : []
}

function stateFolders(options: PostDetailsOptions): string[] {
  return (['approved', 'drafts', 'published'] as const).map((state) => options.states?.[state] ?? state)
}

interface Copy {
  title?: unknown
  name?: unknown
  hook?: unknown
  caption?: unknown
}

function asCopy(value: unknown): Copy | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Copy) : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/** The first line of a text that is not blank. */
function firstLine(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== '')
}

async function firstOf<T, R>(items: T[], read: (item: T) => Promise<R | undefined>): Promise<R | undefined> {
  for (const item of items) {
    const result = await read(item)
    if (result !== undefined) return result
  }
  return undefined
}

function unique<T>(items: T[]): T[] {
  return [...new Set(items)]
}

async function realpathOrUndefined(path: string): Promise<string | undefined> {
  try {
    return await realpath(path)
  } catch {
    return undefined
  }
}

async function insideAny(path: string, roots: string[]): Promise<boolean> {
  for (const root of roots) {
    const real = await realpathOrUndefined(root)
    if (real && path.startsWith(real + sep)) return true
  }
  return false
}
