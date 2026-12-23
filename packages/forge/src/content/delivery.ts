/**
 * The delivery of one post (`deliver`, ReelForge's delivery.py): its media checked and gathered in
 * <renders>/<post>/delivery/, ready to open or to hand over, with nothing published.
 *
 *     delivery/
 *       slides/01.jpg … slides/NN.jpg   # the carousel, in order (an animated slide is NN.mp4)
 *       reel.mp4, image.jpg             # the other formats of the post, if it has them
 *       caption.txt
 *       preview.html                    # one self-contained page: every slide and the caption
 *       <post>.zip                      # all of the above
 *
 * The render is reused while nothing it depends on changed (the source fingerprint: the post
 * folder, the brand pack, reelforge.toml, the engine files and version) and the rendered files are
 * intact (one hash per format, in <renders>/<post>/delivery.json); otherwise only the formats
 * concerned are rendered again, through the Renderer. `force` renders everything, the cached
 * slides of the carousel (<renders>/<post>/carousel/.slides/) too. Before the delivery is ready,
 * the slides are checked for order, number and size against the template of the carousel.
 */

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join as joinNative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { composed, type PyDict, type Scope } from '../models/index.ts'
import { videoSize } from '../media/index.ts'
import { config as configs, paths, py, pyjson, pypath } from '../project/index.ts'
import { zipped, type Member } from '../reader/zip.ts'
import { DeliveryError } from './errors.ts'
import * as handoff from './handoff.ts'
import * as postFormats from './post-formats.ts'
import { CAPTION, type Renderer } from './renderer.ts'

export const RECEIPT = 'delivery.json'
/** The cache of the carousel slides, one file per slide key, in <renders>/<post>/carousel/. */
export const SLIDE_CACHE = '.slides'
export const FOLDER = 'delivery'
/** What a source fingerprint skips in a post folder: the publication record, the metrics and the
 * notes of the recordings (contracts/bloopers), none of which the render reads. */
export const SKIPPED = new Set(['publication.json', 'insights.json', 'bloopers.json', '.DS_Store'])
/** The size of the composition of a template page (`data-width`, `data-height` of #root). */
export const ROOT_SIZE = /id="root"[^>]*?data-width="(\d+)"[^>]*?data-height="(\d+)"/s
/** The version of ReelForge whose files this package writes, as delivery.json's `engine`. */
export const ENGINE_VERSION = '0.16.0'

/** The engine files of this package's side of the render: the built-in blocks of packages/models
 * (their templates) and this package. */
export function enginePlaces(): string[] {
  const models = dirname(dirname(dirname(fileURLToPath(import.meta.resolve('../models/index.ts')))))
  return [joinNative(models, 'blocks')]
}

/** shutil.copyfile: the bytes only, the new file with its own time and mode (Node's copyFile may
 * keep those of the source, and the zip takes them). */
const copyFile = (source: string, target: string): void => writeFileSync(target, readFileSync(source))

const PACKAGE = dirname(dirname(dirname(fileURLToPath(import.meta.url))))

const resolved = (path: string): string => pypath.resolve(path, process.cwd())

/** Every file under `places` (files and folders), resolved and in Path order, without the
 * skipped names, `__pycache__` and hidden parts. */
export function filesOf(places: ReadonlyArray<string | null | undefined>): string[] {
  const found = new Set<string>()
  const walk = (folder: string, hidden: boolean, add: (path: string) => void): void => {
    for (const name of readdirSync(folder)) {
      const path = pypath.join(folder, name)
      let stat
      try {
        stat = statSync(path)
      } catch {
        continue
      }
      const skip = hidden || name.startsWith('.')
      if (stat.isDirectory()) walk(path, skip, add)
      else if (stat.isFile() && !skip && !SKIPPED.has(name)) add(path)
    }
  }
  for (const place of places) {
    if (place === null || place === undefined) continue
    if (pypath.isFile(place)) found.add(resolved(place))
    else if (pypath.isDir(place)) {
      walk(place, false, (path) => {
        if (!pypath.parts(path).includes('__pycache__')) found.add(resolved(path))
      })
    }
  }
  return [...found].sort(pypath.comparePaths)
}

/** The SHA-256 of `extra`, then of each file: its path, a zero byte and the digest of its bytes. */
export function digestOf(entries: Iterable<readonly [string, Uint8Array]>, extra = ''): string {
  const total = createHash('sha256').update(extra, 'utf8')
  for (const [path, data] of entries) {
    total.update(Buffer.concat([Buffer.from(path, 'utf8'), Buffer.from([0])]))
    total.update(createHash('sha256').update(data).digest())
  }
  return total.digest('hex')
}

const digest = (files: readonly string[], extra = ''): string => digestOf(files.map((path) => [path, readFileSync(path)] as const), extra)

/** The files and folders the render of the post in `folder` reads. */
function places(folder: string, scope: Scope, renderer: Renderer | null): Array<string | null> {
  const pack = scope.brand
  return [
    folder,
    pack.folder,
    pack.tokens,
    pack.mark,
    ...pack.fonts.map((font) => font.file),
    pack.sfx,
    pack.music,
    pack.presenter?.folder ?? null,
    pack.blocks,
    pack.models,
    ...pack.required_assets.map((asset) => asset.file),
    // The Three.js models: the library and their folder.
    ...(pack.three ? [pack.three.library, pack.three.folder] : []),
    pypath.join(scope.config.root, configs.FILE),
    ...enginePlaces(),
    ...(renderer?.places ?? []),
  ]
}

/** The fingerprint of what the render of the post in `folder` depends on. */
export function sourceFingerprint(folder: string, formats: readonly string[], scope: Scope, renderer: Renderer | null = null): string {
  return digest(filesOf(places(folder, scope, renderer)), `${ENGINE_VERSION}|${formats.join(',')}`)
}

/** What every slide of the carousel depends on besides its own text, for the cache of the slides
 * the render keeps: the source fingerprint without the post's copy.json, with the engine's own
 * code. */
export function slideFingerprint(folder: string, scope: Scope, renderer: Renderer | null = null): string {
  const copy = resolved(pypath.join(folder, 'copy.json'))
  const files = filesOf([...places(folder, scope, renderer), PACKAGE]).filter((path) => path !== copy)
  return digest(files, `${ENGINE_VERSION}|slides`)
}

/** The rendered files of each format of the post, and of the caption. */
export function mediaOf(outFolder: string, formats: readonly string[], slides: number): Map<string, string[]> {
  const found = new Map<string, string[]>([[CAPTION, [pypath.join(outFolder, 'caption.txt')]]])
  for (const format of formats) {
    if (format === 'carousel') found.set(format, Array.from({ length: slides }, (_, n) => handoff.slidePath(outFolder, n + 1)))
    else if (format === 'reel') found.set(format, [pypath.join(outFolder, 'reel.mp4')])
    else found.set(format, [pypath.join(outFolder, 'image.jpg')])
  }
  return found
}

/** One hash per format of its files; null if one is missing or empty. */
export function mediaHashes(media: ReadonlyMap<string, readonly string[]>): Map<string, string | null> {
  const intact = (path: string): boolean => pypath.isFile(path) && statSync(path).size > 0
  return new Map([...media].map(([format, files]) => [format, files.length && files.every(intact) ? digest(files) : null]))
}

/** The width and height of the JPEG bytes `data`, from its frame header; null without one. */
export function jpegSize(data: Uint8Array): [number, number] | null {
  if (data[0] !== 0xff || data[1] !== 0xd8) return null
  let at = 2
  while (at + 4 <= data.length) {
    if (data[at] !== 0xff) return null
    const marker = data[at + 1]!
    if (marker === 0xd8 || marker === 0x01 || (0xd0 <= marker && marker <= 0xd7)) {
      at += 2
      continue
    }
    const length = (data[at + 2]! << 8) | data[at + 3]!
    if (0xc0 <= marker && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (at + 9 > data.length) return null
      return [(data[at + 7]! << 8) | data[at + 8]!, (data[at + 5]! << 8) | data[at + 6]!]
    }
    at += 2 + length
  }
  return null
}

/** The size of the carousel slides by its template: the filled project, or the engine page. */
export function templateSize(outFolder: string, renderer: Renderer | null = null): [number, number] | null {
  for (const page of [pypath.join(outFolder, 'carousel/index.html'), renderer?.carouselTemplate ?? null]) {
    if (page === null || !pypath.isFile(page)) continue
    const match = ROOT_SIZE.exec(pypath.readText(page))
    if (match) return [Number(match[1]), Number(match[2])]
  }
  return null
}

/** The size of a video slide (packages/media, with ffprobe); a test gives its own. */
export type VideoSize = (file: string) => Promise<[number, number] | null>

/** Order, number and size of the slides against the template of the carousel. */
export async function slideProblems(outFolder: string, count: number, renderer: Renderer | null = null, video: VideoSize = videoSize): Promise<string[]> {
  const problems = handoff.carouselProblems(outFolder, count)
  if (problems.length) return problems
  const size = templateSize(outFolder, renderer)
  if (size === null) return ['carousel: the size of the template cannot be read']
  for (let number = 1; number <= count; number++) {
    const path = handoff.slidePath(outFolder, number)
    const animated = path.endsWith('.mp4')
    const found = animated ? await video(path) : jpegSize(readFileSync(path))
    if (found === null) {
      problems.push(`carousel: slide ${number} is not ${animated ? 'an MP4 video' : 'a JPEG'} (${resolved(path)})`)
    } else if (found[0] !== size[0] || found[1] !== size[1]) {
      problems.push(`carousel: slide ${number} is ${found[0]}×${found[1]}, the template is ${size[0]}×${size[1]} (${resolved(path)})`)
    }
  }
  return problems
}

/** html.escape(text) */
export function escape(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
}

const base64 = (path: string): string => readFileSync(path).toString('base64')

/** preview.html: every slide (a JPEG inline, an animated slide by its file), the other media and
 * the caption, in one page. */
export function previewHtml(name: string, slides: readonly string[], caption: string, others: readonly string[]): string {
  const figures = slides
    .map((path, n) => {
      const shown = path.endsWith('.mp4')
        ? `<video controls loop muted playsinline src="slides/${pypath.name(path)}"></video>`
        : `<img alt="Slide ${n + 1}" src="data:image/jpeg;base64,${base64(path)}">`
      return `<figure>${shown}<figcaption>${n + 1}</figcaption></figure>`
    })
    .join('\n')
  const media = others
    .map((path) => (path.endsWith('.mp4') ? `<video controls src="${pypath.name(path)}"></video>` : `<img alt="${pypath.name(path)}" src="data:image/jpeg;base64,${base64(path)}">`))
    .join('\n')
  return (
    '<!doctype html>\n<html><head><meta charset="utf-8">' +
    `<title>${escape(name)}</title><style>` +
    'body{font-family:system-ui,sans-serif;margin:24px;background:#f4f4f4}' +
    '.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}' +
    'img,video{width:100%;display:block;border-radius:6px}figure{margin:0}' +
    'figcaption{text-align:center;color:#555}pre{white-space:pre-wrap;background:#fff;' +
    'padding:16px;border-radius:6px}</style></head><body>' +
    `<h1>${escape(name)}</h1><div class="grid">${figures}${media}</div>` +
    `<h2>Caption</h2><pre>${escape(caption)}</pre></body></html>\n`
  )
}

/** A delivery done: the post, its folder, the pieces rendered again and the files written. */
export interface Delivery {
  post: string
  folder: string
  rendered: string[]
  files: { slides: string[]; reel: string | null; image: string | null; caption: string; preview: string; zip: string }
}

/** The delivery as `deliver --json` prints it. */
export function asDict(done: Delivery): PyDict {
  return new Map<string, py.Py>([
    ['post', done.post],
    ['ready', true],
    ['reused', !done.rendered.length],
    ['rendered', [...done.rendered]],
    ['folder', done.folder],
    ['slides', [...done.files.slides]],
    ['reel', done.files.reel],
    ['image', done.files.image],
    ['caption', done.files.caption],
    ['preview', done.files.preview],
    ['zip', done.files.zip],
  ])
}

/** The delivery for people. */
export function text(done: Delivery): string {
  const how = done.rendered.length ? `rendered again: ${done.rendered.join(', ')}` : 'render reused'
  const lines = [`${done.post}: delivery ready (${how})`, `folder: ${done.folder}`]
  if (done.files.slides.length) lines.push(`slides: ${done.files.slides.length}`)
  return [...lines, `preview: ${done.files.preview}`, `zip: ${done.files.zip}`].join('\n')
}

/** The time and the mode of a file in the zip, as ZipFile.write takes them (its modification time
 * in local time, its st_mode); a test gives fixed ones. */
export type ZipStamp = (file: string) => Pick<Member, 'date' | 'mode'>

export const fileStamp: ZipStamp = (file) => {
  const stat = statSync(file)
  const at = new Date(Math.floor(stat.mtimeMs / 1000) * 1000)
  return { date: [at.getFullYear(), at.getMonth() + 1, at.getDate(), at.getHours(), at.getMinutes(), at.getSeconds()], mode: stat.mode & 0xffff }
}

export interface DeliverOptions {
  /** `render(parts)`: renders again the pieces of `parts` (formats and `caption`). */
  render: (parts: readonly string[]) => void | Promise<void>
  force?: boolean
  renderer?: Renderer | null
  video?: VideoSize
  zipStamp?: ZipStamp
}

/** Delivers post `cf`: renders again, with `render`, what changed or is missing, checks the result
 * and packs it. Stops with DeliveryError. */
export async function deliver(cf: string, content: string, out: string, scope: Scope, options: DeliverOptions): Promise<Delivery> {
  const renderer = options.renderer ?? null
  const post = composed(cf, scope, content)
  const formats = postFormats.required(cf, content, scope.config)
  const folder = paths.postFolder(scope.config, cf, content)
  const outFolder = pypath.join(out, cf)
  const receiptFile = pypath.join(outFolder, RECEIPT)
  const previous = pypath.isFile(receiptFile) ? (pyjson.loads(pypath.readText(receiptFile)) as PyDict) : new Map<string, py.Py>()
  const source = sourceFingerprint(folder, formats, scope, renderer)
  const count = ((handoff.build(cf, post, content, outFolder, scope, { formats }).get('creative') as PyDict).get('slides') as string[]).length
  let hashes = mediaHashes(mediaOf(outFolder, formats, count))
  if (options.force) rmSync(pypath.join(outFolder, 'carousel', SLIDE_CACHE), { recursive: true, force: true })
  const parts = [...formats, CAPTION]
  let stale: string[]
  if (options.force || !py.equal(previous.get('source'), source)) stale = parts
  else {
    const known = previous.has('media') ? previous.get('media')! : new Map()
    stale = parts.filter((part) => hashes.get(part) === null || !py.equal(hashes.get(part), py.isDict(known) ? known.get(part) : undefined))
  }
  if (formats.includes('carousel') && !stale.length && (await slideProblems(outFolder, count, renderer, options.video)).length) stale = ['carousel']
  if (stale.length) {
    await options.render(stale)
    hashes = mediaHashes(mediaOf(outFolder, formats, count))
  }
  const item = handoff.inspect(cf, content, out, scope)
  const listed = item.get('problems') as string[]
  const problems = [...listed, ...(item.get('missing') as string[]).filter((piece) => piece !== 'carousel' || !listed.length).map((piece) => `${piece}: missing in ${resolved(outFolder)}`)]
  if (formats.includes('carousel') && !(item.get('missing') as string[]).includes('carousel')) problems.push(...(await slideProblems(outFolder, count, renderer, options.video)))
  if (problems.length) throw new DeliveryError(problems.join('\n'))
  writeFileSync(receiptFile, py.dumps(new Map<string, py.Py>([['engine', ENGINE_VERSION], ['source', source], ['media', hashes]]), 2, true) + '\n')
  return pack(cf, outFolder, formats, count, stale, options.zipStamp ?? fileStamp)
}

function pack(cf: string, outFolder: string, formats: readonly string[], count: number, stale: string[], stamp: ZipStamp): Delivery {
  const target = resolved(pypath.join(outFolder, FOLDER))
  if (existsSync(target)) rmSync(target, { recursive: true })
  mkdirSync(pypath.join(target, 'slides'), { recursive: true })
  const width = Math.max(2, String(count).length)
  const slides: string[] = []
  if (formats.includes('carousel')) {
    for (let n = 1; n <= count; n++) {
      const source = handoff.slidePath(outFolder, n)
      const copy = pypath.join(target, 'slides', `${String(n).padStart(width, '0')}${source.slice(source.lastIndexOf('.'))}`)
      copyFile(source, copy)
      slides.push(copy)
    }
  } else {
    rmdirSync(pypath.join(target, 'slides'))
  }
  const others: string[] = []
  for (const [format, name] of [['reel', 'reel.mp4'], ['image', 'image.jpg']] as const) {
    if (formats.includes(format)) {
      copyFile(pypath.join(outFolder, name), pypath.join(target, name))
      others.push(pypath.join(target, name))
    }
  }
  const caption = pypath.join(target, 'caption.txt')
  copyFile(pypath.join(outFolder, 'caption.txt'), caption)
  const preview = pypath.join(target, 'preview.html')
  writeFileSync(preview, previewHtml(cf, slides, pypath.readText(caption), others))
  const archive = pypath.join(target, `${cf}.zip`)
  const members = [...slides, ...others, caption, preview].map((path) => ({ name: pypath.relativeTo(path, target)!, data: readFileSync(path), ...stamp(path) }))
  writeFileSync(archive, zipped(members))
  const files = {
    slides,
    reel: formats.includes('reel') ? pypath.join(target, 'reel.mp4') : null,
    image: formats.includes('image') ? pypath.join(target, 'image.jpg') : null,
    caption,
    preview,
    zip: archive,
  }
  const listed = [...files.slides, files.caption, files.preview, files.zip, ...[files.reel, files.image].filter((path): path is string => path !== null)]
  const missing = listed.filter((path) => !pypath.isFile(path))
  if (missing.length) throw new DeliveryError(missing.map((path) => `not written: ${path}`).join('\n'))
  return { post: cf, folder: target, rendered: stale, files }
}
