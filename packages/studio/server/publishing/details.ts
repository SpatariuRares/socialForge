/**
 * What the details panel shows of a post: its title, hook, the first line of
 * its caption and its preview image, read from the files of the post. Only
 * reads: nothing is moved or written.
 */
import { join } from 'node:path'
import type { CalendarPost } from '../../shared/calendar'
import type { CalendarSource } from './calendar'
import { postFolder, undatedId } from './checks'
import { listNames, readJson, readText } from '../fs'
import { POST_ID_PATTERN, type PostState } from './project'
import { findPreview, previewUrl } from './preview'
import { handoffSeries } from './handoff'
import { mediaFiles } from './scheduling/checks'

export interface PostDetailsOptions {
  /** The project's content folder, where each post keeps its copy.json. */
  contentDir?: string
  /** The state folder names, when the project renames them. */
  states?: Partial<Record<PostState, string>>
  /** The ReelForge renders folder, where the rendered images of each post live. */
  rendersDir?: string
  /** The scheduled folders named by date, by the label their `cf` starts with. */
  datedFolders?: { label: string; dir: string }[]
  /** The profile's API the preview URLs point to, `/api` by default. */
  apiBase?: string
}

/**
 * Wrap a calendar source so each post carries its title (`title`, else
 * `name` of copy.json), its hook, the first line of its caption and, when
 * the renders folder holds one, the URL of its preview image; a carousel
 * also carries its number of slides (`slideCount`).
 *
 * copy.json is looked for in the post's own folder, then in the content
 * folder under the same post folder name (or its `<id>` without the date).
 * The caption comes from copy.json, else from `caption.txt` of the post's
 * own folder or of its renders folder; a first line that opens with the hook
 * is skipped, so the panel shows the hook once. The preview is the one of
 * `server/preview.ts`, shared with the candidates.
 */
export function withPostDetails(source: CalendarSource, options: PostDetailsOptions): CalendarSource {
  return async () => {
    const data = await source()
    const posts = await Promise.all(data.posts.map((post) => addDetails(post, options)))
    return { ...data, posts }
  }
}

/**
 * The files of a post: its copy.json, and the folders that can hold its
 * rendered files and caption.txt, the post's own folder first, then its
 * renders folder. Shared with scheduling (`server/scheduling/`).
 */
export async function readPostFiles(
  post: Pick<CalendarPost, 'cf' | 'alsoIn'>,
  options: PostDetailsOptions,
): Promise<{ copy?: Copy; folders: string[] }> {
  const cfs = [post.cf, ...(post.alsoIn ?? []).map((entry) => entry.cf)].filter((cf) => cf !== '')
  const own = cfs.flatMap((cf) => ownFolder(cf, options) ?? [])
  const names = unique(cfs.flatMap((cf) => folderNames(cf)))
  const copyFolders = unique([...own, ...names.flatMap((name) => contentFolders(name, options))])
  const copy = await firstOf(copyFolders, async (folder) => asCopy(await readJson(join(folder, 'copy.json'))))
  const folders = unique([...own, ...names.flatMap((name) => (options.rendersDir ? [join(options.rendersDir, name)] : []))])
  return { copy, folders }
}

/** The whole caption of a post: `caption` of copy.json, else its caption.txt. Shared with the Instagram source. */
export async function readCaption(post: Pick<CalendarPost, 'cf' | 'alsoIn'>, options: PostDetailsOptions): Promise<string | undefined> {
  const { copy, folders } = await readPostFiles(post, options)
  return text(copy?.caption) ?? (await firstOf(folders, async (folder) => text(await readText(join(folder, 'caption.txt')))))
}

async function addDetails(post: CalendarPost, options: PostDetailsOptions): Promise<CalendarPost> {
  const { copy, folders: captionFolders } = await readPostFiles(post, options)
  const series = text(copy?.series) ?? await firstOf(captionFolders, handoffSeries)
  const hook = text(copy?.hook)
  const caption =
    firstLine(copy?.caption, hook) ??
    (await firstOf(captionFolders, async (folder) => firstLine(await readText(join(folder, 'caption.txt')), hook)))
  const preview = await findPreview(options.rendersDir, post.id)
  const slides = post.kind === 'carousel' ? await slideCount(captionFolders, copy) : undefined
  // Queued and published posts went out with their files: only a planned one can lack them.
  const unrendered = post.state === 'planned' && !(await hasRenderedFiles(captionFolders, post.kind))

  return {
    ...post,
    name: text(copy?.title) ?? text(copy?.name) ?? post.name,
    ...(series && { series }),
    ...(hook && { hook }),
    ...(caption && { caption }),
    ...(preview && { preview: previewUrl(post.id, options.apiBase) }),
    ...(slides !== undefined && { slides }),
    ...(unrendered && { unrendered: true as const }),
  }
}

/** Whether a folder of the post holds a rendered file of its format: a slide, reel.mp4 or image.jpg. */
async function hasRenderedFiles(folders: string[], format: CalendarPost['kind']): Promise<boolean> {
  for (const folder of folders) {
    const names = (await listNames(folder, { files: true }).catch(() => undefined)) ?? []
    if (mediaFiles(format, names).length > 0) return true
  }
  return false
}

/** A rendered carousel slide, as ReelForge names it: `post-<n>.jpg`, or `post-<n>.mp4` for an animated one. */
const SLIDE_FILE = /^post-\d+\.(jpg|mp4)$/

/**
 * The slides of a carousel: the rendered slide files of the first folder
 * that has any (the post's own folder, then its renders folder), else the
 * length of `slides` of copy.json (a field of the engine, not of the
 * contract, and a lower bound: a model can add a cover and a closing slide).
 */
async function slideCount(folders: string[], copy: Copy | undefined): Promise<number | undefined> {
  for (const folder of folders) {
    const count = ((await listNames(folder, { files: true }).catch(() => undefined)) ?? []).filter((name) => SLIDE_FILE.test(name)).length
    if (count > 0) return count
  }
  return Array.isArray(copy?.slides) && copy.slides.length > 0 ? copy.slides.length : undefined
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

export interface Copy {
  title?: unknown
  name?: unknown
  series?: unknown
  formats?: unknown
  hook?: unknown
  caption?: unknown
  slides?: unknown
}

/** Project-defined label shared by calendar entries and undated candidates. */
export function editorialSeries(copy: Copy | undefined): Pick<CalendarPost, 'series'> {
  const series = text(copy?.series)
  return series ? { series } : {}
}

function asCopy(value: unknown): Copy | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Copy) : undefined
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * The first line of a text that is not blank and does not open with `hook`
 * (captions often open with the hook, which the details already show).
 */
function firstLine(value: unknown, hook?: string): string | undefined {
  if (typeof value !== 'string') return undefined
  const lines = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
  const first = lines[0]
  return first !== undefined && hook !== undefined && opensWith(first, hook) ? lines[1] : first
}

/** Whether `line` opens with the words of `hook`, whole words, ignoring case, punctuation and emoji. */
function opensWith(line: string, hook: string): boolean {
  const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
  const [said, opening] = [words(line), words(hook)]
  return opening !== '' && (said === opening || said.startsWith(`${opening} `))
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
