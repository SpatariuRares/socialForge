/**
 * The whole media of a post for its preview: every carousel slide, the reel
 * with its cover moment, the image and the full caption with its counts. A
 * request names the post folders and a rendered file name, never a path;
 * a file is served only when its real path, symbolic links followed, is
 * inside the trusted media roots scheduling uses. Reads only.
 */
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { Format } from '../../shared/calendar'
import type { CaptionMedia, FormatMedia, MediaFile, MediaSlide, PostMedia } from '../../shared/postMedia'
import { realPathInside } from '../fs'
import { coverMoment } from './handoff'
import { readPostFiles, type PostDetailsOptions } from './details'
import { captionCounts, MAX_CAPTION_CHARACTERS, MAX_HASHTAGS, mediaFiles } from './scheduling/checks'
import { captionFile, projectRoots, renderedFolder } from './scheduling'
import type { MediaFilesRead } from './sources/instagram'

export interface MediaReaderOptions {
  /** Where the post files are, as the details panel finds them. */
  files: PostDetailsOptions
  /** The extra trusted media roots of scheduling (`STUDIO_MEDIA_ROOTS`). */
  mediaRoots?: string[]
  /** The files of a media published outside Studio, read from Instagram for an off-plan post (`instagram/<media id>`). */
  instagram?: MediaFilesRead
}

/** The calendar folder of an off-plan post: `instagram/<media id>`, owned by Instagram, with no folder on disk. */
const OFF_PLAN = /^instagram\/([0-9]+)$/

export interface MediaReader {
  /** The media of the post with these folders (`cf`, then those of `alsoIn`), its own format first. */
  read(cfs: string[], format: Format): Promise<PostMedia>
  /** The path of one rendered file of the post, or undefined when it is not a trusted media file. */
  file(cfs: string[], name: string): Promise<string | undefined>
  /**
   * The files to publish the post by hand, for the plan B export: every
   * slide of a carousel in order, numbered `01.jpg`, `02.mp4`, ..., or the
   * reel or image as one file; or the first problem that stops the export.
   */
  exportFiles(cfs: string[], format: Format): Promise<{ files: ExportFile[] } | { problem: string }>
}

/** One file of an export: its name in the download and the trusted path it is read from. */
export interface ExportFile {
  name: string
  path: string
}

const SLIDE = /^post-(\d+)\.(jpg|mp4)$/
const OTHER_FORMATS: Format[] = ['carousel', 'reel', 'image']

/** The format whose files are named so: a slide, `reel.mp4` or `image.jpg`. */
function formatOfFile(name: string): Format | undefined {
  if (SLIDE.test(name)) return 'carousel'
  if (name === 'reel.mp4') return 'reel'
  if (name === 'image.jpg') return 'image'
  return undefined
}

export function createMediaReader(options: MediaReaderOptions): MediaReader {
  const roots = projectRoots(options.files, options.mediaRoots)

  const postFiles = (cfs: string[]) => {
    const [cf = '', ...others] = cfs
    return readPostFiles({ cf, alsoIn: others.map((other) => ({ cf: other, dateSource: 'folder' as const })) }, options.files)
  }

  /** The folder and rendered media files of a format: the first folder that holds any. */
  async function formatFiles(folders: string[], format: Format): Promise<{ folder?: string; files: string[] }> {
    const folder = await renderedFolder(folders, format)
    // Every entry, links included: a link that leaves the media roots is shown as a problem, not hidden.
    const names = folder ? await readdir(folder).catch(() => []) : []
    return { folder, files: mediaFiles(format, names) }
  }

  /** Why a rendered file cannot be shown, or undefined when it can. */
  async function problemOf(path: string, name: string): Promise<string | undefined> {
    try {
      if (!(await stat(path)).isFile()) return `${name} is not a file.`
    } catch {
      return `${name} cannot be read.`
    }
    if (!(await realPathInside(path, roots))) return `${name} is outside the trusted media folders.`
    return undefined
  }

  const mediaFile = (cfs: string[], name: string): MediaFile => {
    const query = new URLSearchParams(cfs.map((cf) => ['cf', cf]))
    query.set('file', name)
    return { file: name, url: `${options.files.apiBase ?? '/api'}/media?${query}`, kind: name.endsWith('.mp4') ? 'video' : 'image' }
  }

  async function single(cfs: string[], folder: string | undefined, name: string): Promise<{ media?: MediaFile; problem?: string }> {
    if (!folder) return { problem: `${name} is missing.` }
    const problem = await problemOf(join(folder, name), name)
    return problem ? { problem } : { media: mediaFile(cfs, name) }
  }

  /** The render version of a format: the newest modification time of its rendered files. */
  async function renderedAt(folder: string | undefined, files: string[]): Promise<string | undefined> {
    if (!folder) return undefined
    const times = await Promise.all(files.map((name) => stat(join(folder, name)).then((info) => info.mtimeMs, () => undefined)))
    const known = times.filter((time): time is number => time !== undefined)
    return known.length > 0 ? new Date(Math.max(...known)).toISOString() : undefined
  }

  async function formatMedia(cfs: string[], folders: string[], format: Format): Promise<FormatMedia> {
    const { folder, files } = await formatFiles(folders, format)
    const version = await renderedAt(folder, files)
    return { ...(await formatContent(cfs, folder, files, format)), ...(version && { renderedAt: version }) }
  }

  async function formatContent(cfs: string[], folder: string | undefined, files: string[], format: Format): Promise<FormatMedia> {
    if (format === 'carousel') {
      if (!folder || files.length === 0) return { format, slides: [], problem: 'No slides: post-1.jpg is missing.' }
      const byNumber = new Map<number, string>()
      for (const name of files) {
        const number = Number(SLIDE.exec(name)?.[1])
        if (!byNumber.has(number)) byNumber.set(number, name)
      }
      const last = Math.max(...byNumber.keys())
      const slides: MediaSlide[] = []
      for (let number = 1; number <= last; number++) {
        const name = byNumber.get(number)
        slides.push({ number, ...(name ? await single(cfs, folder, name) : { problem: `post-${number} is missing.` }) })
      }
      return { format, slides }
    }
    const name = format === 'reel' ? 'reel.mp4' : 'image.jpg'
    const { media, problem } = await single(cfs, files.length > 0 ? folder : undefined, name)
    if (format === 'image') return { format, ...(media && { image: media }), ...(problem && { problem }) }
    const coverMs = folder && media ? await coverMoment(folder) : undefined
    return { format, ...(media && { video: media }), ...(coverMs !== undefined && { coverMs }), ...(problem && { problem }) }
  }

  /** An off-plan post's media as Instagram shows them; the files are Instagram's URLs, never served by Studio. */
  async function publishedMedia(id: string, format: Format, read: MediaFilesRead): Promise<PostMedia> {
    const found = await read(id)
    if (!('files' in found)) {
      const problem = `Published outside Studio; its media could not be read from Instagram: ${found.message}`
      return { formats: [format === 'carousel' ? { format, slides: [], problem } : { format, problem }] }
    }
    const files = found.files.map((file, index): MediaFile => ({ file: `instagram-${index + 1}`, url: file.url, kind: file.kind }))
    const own = found.format ?? format
    const media: FormatMedia =
      own === 'carousel'
        ? { format: own, slides: files.map((file, index) => ({ number: index + 1, media: file })), ...(files.length === 0 && { problem: 'Instagram gave no slides for this post.' }) }
        : own === 'reel'
          ? { format: own, ...(files[0] ? { video: files[0] } : { problem: 'Instagram gave no video for this reel.' }) }
          : { format: own, ...(files[0] ? { image: files[0] } : { problem: 'Instagram gave no image for this post.' }) }
    return { formats: [media], ...(found.caption !== undefined && found.caption.trim() !== '' && { caption: captionMedia(found.caption) }) }
  }

  return {
    async read(cfs, format) {
      const offPlan = cfs.length === 1 ? OFF_PLAN.exec(cfs[0]) : null
      if (offPlan && options.instagram) return publishedMedia(offPlan[1], format, options.instagram)
      const { copy, folders } = await postFiles(cfs)
      const formats = [await formatMedia(cfs, folders, format)]
      for (const other of OTHER_FORMATS) {
        if (other === format || (await formatFiles(folders, other)).files.length === 0) continue
        formats.push(await formatMedia(cfs, folders, other))
      }
      const text = typeof copy?.caption === 'string' && copy.caption.trim() !== '' ? copy.caption : await captionFile(folders)
      return { formats, ...(text !== undefined && { caption: captionMedia(text) }) }
    },

    async file(cfs, name) {
      const format = formatOfFile(name)
      if (!format) return undefined
      const { folders } = await postFiles(cfs)
      const { folder, files } = await formatFiles(folders, format)
      if (!folder || !files.includes(name)) return undefined
      const path = join(folder, name)
      return (await problemOf(path, name)) === undefined ? path : undefined
    },

    async exportFiles(cfs, format) {
      const { formats } = await this.read(cfs, format)
      const own = formats[0]
      // Only a complete post is exported: a slide missing or untrusted stops it, named.
      const problem = own.format === 'carousel' ? (own.problem ?? own.slides.find((slide) => slide.problem)?.problem) : own.problem
      if (problem) return { problem }
      const single = own.format === 'reel' ? own.video : own.format === 'image' ? own.image : undefined
      const names = own.format === 'carousel' ? own.slides.flatMap((slide) => slide.media?.file ?? []) : single ? [single.file] : []
      const width = Math.max(2, String(names.length).length)
      const files: ExportFile[] = []
      for (const [index, name] of names.entries()) {
        // The same containment check `/api/media` serves through, right before the file is read.
        const path = await this.file(cfs, name)
        if (!path) return { problem: `${name} cannot be read.` }
        const extension = name.slice(name.lastIndexOf('.'))
        files.push({ name: own.format === 'carousel' ? `${String(index + 1).padStart(width, '0')}${extension}` : name, path })
      }
      return files.length > 0 ? { files } : { problem: 'Nothing to export.' }
    },
  }
}

function captionMedia(caption: string): CaptionMedia {
  const text = caption.trim()
  return { text, ...captionCounts(text), maxCharacters: MAX_CAPTION_CHARACTERS, maxHashtags: MAX_HASHTAGS }
}
