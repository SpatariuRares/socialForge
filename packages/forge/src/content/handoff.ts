/**
 * The outbound Handoff contract (`handoff.json`, `handoff_version: 1`, ReelForge's handoff.py):
 * the rendered media and the metadata of a post, for an external publishing app that does not
 * import the engine. The render writes it after each render (`write`); `handoff` builds it live
 * with the state and the readiness of the post (`inspect`).
 */

import { readdirSync, statSync, mkdirSync, writeFileSync } from 'node:fs'
import { AssetsReadError } from '../assets/index.ts'
import { composed, coverMs, ModelsError, modelFirstScene, modelOf, PyException, type PyDict, type Scope } from '../models/index.ts'
import { round } from '../util/pyformat.ts'
import { config as configs, facts, py, pyjson, pypath } from '../project/index.ts'
import { HandoffError } from './errors.ts'
import { reelTiming } from './plans.ts'
import * as postFormats from './post-formats.ts'
import * as publication from './publication.ts'
import * as series from '../reader/series.ts'
import { creativeSummary } from './summary.ts'

export const HANDOFF_VERSION = 1n
export const FILE = 'handoff.json'
/** A slide of the carousel: a JPEG or, for an animated one, an MP4. */
export const SLIDE_FILE = /^post-(\d+)\.(jpg|mp4)$/

const ASCII_DIGITS = (name: string): RegExpMatchArray | null => {
  const found = SLIDE_FILE.exec(name)
  return found && /^[0-9]+$/.test(found[1]!) ? found : null
}

/** The slide files of the carousel in `folder` (`post-N.jpg`, `post-N.mp4`), by slide number. */
export function slideFiles(folder: string): string[] {
  if (!pypath.isDir(folder)) return []
  const found: Array<[bigint, string]> = []
  // Path.iterdir() order (that of the folder), then a stable sort by number, as Python's.
  for (const name of readdirSync(folder)) {
    const path = pypath.join(folder, name)
    const match = ASCII_DIGITS(name)
    if (match && pypath.isFile(path)) found.push([BigInt(match[1]!), path])
  }
  found.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return found.map(([, path]) => path)
}

/** The file of slide `number`: its MP4 if the slide is animated, else its JPEG (which may not
 * exist yet). */
export function slidePath(folder: string, number: bigint | number): string {
  const video = pypath.join(folder, `post-${number}.mp4`)
  return pypath.isFile(video) ? video : pypath.join(folder, `post-${number}.jpg`)
}

const resolved = (path: string): string => pypath.resolve(path, process.cwd())

/** How long the first scene of the reel lasts (with its Voiceover), from the reel timing `timing`
 * the render had or one built here; null when it cannot be built, as ReelForge's handoff swallows
 * the KeyError, IndexError and stops of plans.of. */
function firstSceneSeconds(cf: string, post: PyDict, content: string, scope: Scope): number | null {
  try {
    const timing = reelTiming(cf, post, content, scope)
    return timing.scenes.length ? timing.scenes[0]!.seconds : null
  } catch (error) {
    if (error instanceof ModelsError || error instanceof AssetsReadError) return null
    if (error instanceof PyException && (error.type === 'KeyError' || error.type === 'IndexError')) return null
    throw error
  }
}

/** The `handoff_version: 1` contract of `post` (its folder in `content`) and of the pieces
 * rendered in `outFolder`; `series` only when copy.json names one. `firstScene` is how long the
 * first scene of the reel the render built lasts, if it built one. */
export function build(cf: string, post: PyDict, content: string, outFolder: string, scope: Scope, options: { formats?: readonly string[]; firstScene?: number | null } = {}): PyDict {
  const model = modelOf(post, scope)
  const named = series.of(post)
  const formats = options.formats ?? postFormats.of(post, scope.config)
  // An explicit image variant can have valid copy without the fields of the carousel.
  const carouselOptional = model.image !== null && formats.includes('image') && !formats.includes('carousel')
  const summary = creativeSummary(post, scope, model, carouselOptional)
  const captionPath = pypath.join(outFolder, 'caption.txt')
  const hasCaption = pypath.isFile(captionPath)
  const caption = hasCaption ? py.strip(pypath.readText(captionPath)) : py.strip(py.str(py.truthy(post.get('caption')) ? post.get('caption') : ''))
  const reelPath = pypath.join(outFolder, 'reel.mp4')
  let rendered: py.Py = null
  if (pypath.isFile(reelPath)) {
    let first: number | null
    let cover: bigint | null
    if (model.cover !== null) {
      // A montage picks the moment of its cover (`cover_at`): its first scene is the one that
      // puts the cover there (Model.first_scene).
      first = Number(modelFirstScene(model, post, scope))
      cover = BigInt(round(model.cover(post) * 1000, 0))
    } else {
      first = options.firstScene === undefined || options.firstScene === null ? firstSceneSeconds(cf, post, content, scope) : options.firstScene
      cover = first === null ? null : coverMs(first)
    }
    rendered = new Map<string, py.Py>([
      ['file', resolved(reelPath)],
      ['cover_ms', cover],
      ['first_scene_seconds', first],
    ])
  }
  const slides = slideFiles(outFolder)
  const imagePath = pypath.join(outFolder, 'image.jpg')
  const name = post.get('name')
  const found = new Map<string, py.Py>([
    ['handoff_version', HANDOFF_VERSION],
    ['post', cf],
    ['name', py.truthy(name) ? name! : cf],
    ['model', summary.model],
  ])
  if (named !== null) found.set('series', named)
  found.set('language', scope.config.language)
  found.set('caption', caption)
  found.set('caption_file', hasCaption ? resolved(captionPath) : null)
  found.set('reel', rendered)
  found.set('carousel', slides.length ? new Map([['files', slides.map(resolved)]]) : null)
  found.set('image', pypath.isFile(imagePath) ? new Map([['file', resolved(imagePath)]]) : null)
  found.set('creative', new Map<string, py.Py>([
    ['hook', summary.hook],
    ['outfit', summary.outfit],
    ['slides', summary.slides],
  ]))
  return found
}

/** Writes handoff.json in `outFolder` and returns its path. */
export function write(cf: string, post: PyDict, content: string, outFolder: string, scope: Scope, options: { formats?: readonly string[]; firstScene?: number | null } = {}): string {
  const payload = build(cf, post, content, outFolder, scope, options)
  mkdirSync(outFolder, { recursive: true })
  const target = pypath.join(outFolder, FILE)
  writeFileSync(target, py.dumps(payload, 2) + '\n')
  return target
}

/** The canonical state (drafts, approved, published, or null for a post directly in `content`)
 * and the folder of post `cf`. */
export function locate(cf: string, content: string, scope: Scope): [string | null, string] {
  const problem = facts.postIdProblem(cf)
  if (problem) throw new HandoffError(problem)
  const canonical = Object.keys(configs.STATES)
  const folders = configs.states(scope.config)
  const found = folders.flatMap((state, n) => (pypath.isDir(pypath.join(content, state, cf)) ? [[canonical[n]!, pypath.join(content, state, cf)] as [string, string]] : []))
  if (found.length > 1) throw new HandoffError(`${cf}: in more than one state (${found.map(([, folder]) => folder).join(', ')})`)
  let state: string | null
  let folder: string
  if (found.length === 1) [state, folder] = found[0]!
  else if (pypath.isDir(pypath.join(content, cf))) [state, folder] = [null, pypath.join(content, cf)]
  else throw new HandoffError(`${cf}: not found in ${content}`)
  if (!pypath.isFile(pypath.join(folder, 'copy.json'))) throw new HandoffError(`${cf}: copy.json is missing in ${folder}`)
  return [state, folder]
}

const size = (path: string): number => statSync(path).size

/** Why the slides in `outFolder` are not the carousel of a post of `count` slides (0: any slide
 * will do), slide by slide. */
export function carouselProblems(outFolder: string, count: number): string[] {
  const found = new Map<bigint, string>()
  const problems: string[] = []
  for (const path of slideFiles(outFolder)) {
    const number = BigInt(SLIDE_FILE.exec(pypath.name(path))![1]!)
    if (found.has(number)) problems.push(`carousel: slide ${number} is both post-${number}.jpg and post-${number}.mp4: render the carousel again`)
    found.set(number, path)
  }
  if (!found.size) return [`carousel: no slides in ${resolved(outFolder)}`]
  for (let number = 1n; number <= BigInt(count); number++) {
    const path = resolved(slidePath(outFolder, number))
    if (!found.has(number)) problems.push(`carousel: slide ${number} is missing (${path})`)
    else if (!size(path)) problems.push(`carousel: slide ${number} is empty (${path})`)
  }
  for (const [number, path] of [...found].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    if (count && !(1n <= number && number <= BigInt(count))) {
      problems.push(`carousel: ${pypath.name(path)} is not one of the ${count} slides of the post: render the carousel again`)
    } else if (!count && !size(path)) {
      problems.push(`carousel: slide ${number} is empty (${resolved(path)})`)
    }
  }
  return problems
}

/** The configured media and the caption (always required) missing in `outFolder`; with the
 * number of `slides`, the carousel needs each of them. */
export function missingPieces(outFolder: string, formats: readonly string[], slides: number | null = null): string[] {
  const missing: string[] = []
  if (formats.includes('reel') && !pypath.isFile(pypath.join(outFolder, 'reel.mp4'))) missing.push('reel')
  if (formats.includes('carousel') && (slides === null ? !slideFiles(outFolder).length : carouselProblems(outFolder, slides).length)) missing.push('carousel')
  if (formats.includes('image') && !pypath.isFile(pypath.join(outFolder, 'image.jpg'))) missing.push('image')
  if (!pypath.isFile(pypath.join(outFolder, 'caption.txt'))) missing.push('caption')
  return missing
}

/** The live Handoff contract of post `cf`, with its state, its formats, whether it is ready, the
 * pieces it misses and, slide by slide, why its carousel is not complete. */
export function inspect(cf: string, content: string, out: string, scope: Scope): PyDict {
  const [state, folder] = locate(cf, content, scope)
  let post: PyDict
  let formats: string[]
  let published: py.Py | null
  try {
    post = composed(cf, scope, content)
    formats = postFormats.ofFolder(folder, scope.config)
    series.of(post)
    published = publication.read(folder)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new HandoffError(`${pypath.join(folder, 'copy.json')}: ${error.message}`)
    if (py.isOsError(error)) throw new HandoffError(`${pypath.join(folder, 'copy.json')}: ${py.oserror(error, (error as NodeJS.ErrnoException).path ?? '')}`)
    if (error instanceof postFormats.FormatsError || error instanceof series.SeriesError) throw new HandoffError(`${cf}: ${error.message}`)
    throw error
  }
  const outFolder = pypath.join(out, cf)
  const payload = build(cf, post, content, outFolder, scope, { formats })
  const slides = ((payload.get('creative') as PyDict).get('slides') as string[]).length
  const missing = missingPieces(outFolder, formats, slides)
  const problems = missing.includes('carousel') ? carouselProblems(outFolder, slides) : []
  return new Map<string, py.Py>([
    ...payload,
    ['state', state],
    ['formats', [...formats]],
    ['ready', !missing.length],
    ['missing', missing],
    ['problems', problems],
    ['publication', published],
  ])
}

/** One post's live Handoff contract, for people. */
export function text(item: PyDict): string {
  const missing = item.get('missing') as string[]
  const readiness = item.get('ready') ? 'yes' : `no (missing ${missing.join(', ')})`
  const lines = [
    `post: ${py.str(item.get('post'))}`,
    `name: ${py.str(item.get('name'))}`,
    `state: ${py.truthy(item.get('state')) ? py.str(item.get('state')) : 'none'}`,
    `model: ${py.str(item.get('model'))}, in ${py.str(item.get('language'))}`,
    ...(py.truthy(item.get('series')) ? [`series: ${py.str(item.get('series'))}`] : []),
    `formats: ${(item.get('formats') as string[]).join(', ')}`,
    `ready: ${readiness}`,
    ...(item.get('problems') as string[]),
  ]
  const published = item.get('publication')
  if (py.truthy(published)) lines.push(`published: ${publication.describe(published as PyDict)}`)
  const reel = item.get('reel')
  if (py.truthy(reel)) lines.push(`reel: ${py.str((reel as PyDict).get('file'))}`)
  const carousel = item.get('carousel')
  if (py.truthy(carousel)) {
    const count = ((carousel as PyDict).get('files') as py.Py[]).length
    lines.push(`carousel: ${count} ${count === 1 ? 'slide' : 'slides'}`)
  }
  const image = item.get('image')
  if (py.truthy(image)) lines.push(`image: ${py.str((image as PyDict).get('file'))}`)
  if (py.truthy(item.get('caption_file'))) lines.push(`caption: ${py.str(item.get('caption_file'))}`)
  const creative = item.get('creative') as PyDict
  if (py.truthy(creative.get('hook'))) lines.push(`hook: ${py.str(creative.get('hook'))}`)
  return lines.join('\n')
}

/** The live Handoff contracts of every approved post in `content`, by folder name. */
export function approved(content: string, out: string, scope: Scope): PyDict[] {
  const folder = pypath.join(content, scope.config.approved)
  if (!pypath.isDir(folder)) return []
  const posts = readdirSync(folder)
    .filter((name) => pypath.isFile(pypath.join(folder, name, 'copy.json')))
    .sort(py.compare)
  return posts.map((name) => inspect(name, content, out, scope))
}

/** The approved posts, for people. */
export function approvedText(items: readonly PyDict[]): string {
  if (!items.length) return 'no approved posts'
  return items
    .map((item) => {
      const missing = item.get('missing') as string[]
      const status = item.get('ready') ? 'ready' : `not ready (missing ${missing.join(', ')})`
      return `${py.str(item.get('post'))}: ${py.str(item.get('name'))} (${py.str(item.get('model'))}), ${status}`
    })
    .join('\n')
}
