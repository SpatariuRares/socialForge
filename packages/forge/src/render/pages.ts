/**
 * The HyperFrames pages of a post (ReelForge's hyperframes.py): the page of each format
 * (formats/<format>/hyperframes/) with the fragments of its blocks (their templates in the folder
 * of each block, the engine's in packages/models, the brand pack's in its own), the theme, the
 * fonts and the logo of the brand pack and the composition variables of the blocks; the talking
 * presenter of the reel (her mouths, poses and blinks); the animated slides of the carousel, each a
 * project of its own. Every page keeps ReelForge's bytes.
 */

import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compose } from '../compose/index.ts'
import { duration, LOOP_MIN, type Runner } from '../media/index.ts'
import { block as makeBlock, escape as htmlEscape, fill, ILLUSTRATIONS, isAnimated, part, PyException, scene3d, unmarked, written, type Block, type Download, type Num, type Overlay, type PyDict, type Scope, type Sound } from '../models/index.ts'
import { brand as brands, language, py, pyjson, pypath, type Brand } from '../project/index.ts'
import { round } from '../util/pyformat.ts'
import { presenter as presenters } from '../assets/index.ts'
import { RenderError } from './errors.ts'
import { timeFrame } from './frame.ts'
import { abs, copyTree, LOOP, PACKAGE, POSTER, PRESENTER, stagedThree, THREE_ASSETS } from './staging.ts'
import { compact, dedent, escape, g, indent, replaceOnce, sub } from './text.ts'

/** The name of the Renderer, the folder of its templates in the formats and the blocks. */
export const NAME = 'hyperframes'
/** The HyperFrames files of a format, copied into the project; the writer makes the page. */
export const PROJECT_FILES = ['hyperframes.json', 'meta.json', 'package.json']
export const GSAP_URL = 'https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js'
// Between apostrophes in hand-written pages, between quotes when the HyperFrames app saves them.
const VARIABLES = /data-composition-variables=(?:'([^']*)'|"([^"]*)")/
const SECTION_START = /(<section\b[^>]*?data-start=")\d+(")/
const COUNT = /(class="count">)[^<]*(<)/
const ROOT_DURATION = /(id="root"[^>]*?data-duration=")([\d.]+)"/
// The start and the duration of the scene, on the root element of the fragment.
const TIMES = /data-start="[\d.]+" data-duration="[\d.]+"/
const TRACK = /data-track-index="(\d+)"/g
/** The tracks of the sounds of the reel format (see hyperframes.py): the whooshes of the cuts on
 * one, the music on theirs or the next one. */
export const CUT_TRACK = 3
// The ids the HyperFrames app gave the music and the whoosh, kept so the projects do not change.
const MUSIC_ID = 'hf-o2hm'
const WHOOSH_ID = 'hf-9x5y'
// The elements of a fragment that show the presenter: a <div> with only the <img> inside, or the
// <img> alone.
const SHOWN = [/\n?[ \t]*<div [^>]*><img [^>]*src="assets\/presenter\/[^"]*"[^>]*><\/div>/g, /\n?[ \t]*<img [^>]*src="assets\/presenter\/[^"]*"[^>]*>/g]
const PRESENTER_IMAGE = /assets\/presenter\/([\w-]+)\.png/g
/** The art of a brand pack without `cover.art`. */
const STYLES = '      /* blocks */\n'
const PARTS = '      <!-- blocks -->\n'
const SCRIPTS = '      // blocks\n'
// The presenter of a scene with a presenter track: her element with the pose image alone in it.
const TALKING = /(<div [^>]*class="presenter[^"]*"[^>]*)>(<img [^>]*>)<\/div>/
const HOP = 'const hop = (target, at) =>'
const TALKING_HOP = "const hop = (target, at) => 'talking' in target.dataset ? tl :"
const TALK = '<div class="talk">'
const FONTS = '      /* fonts */\n'
const SYMBOL = '      <!-- brand symbol -->\n'
// The brand slot of the blocks; blocks written before the English engine use the second spelling.
const HEADERS = ['<!-- brand -->', '<!-- marchio -->']
/** The animated slides of the carousel, one HyperFrames project each (animated/<n>/). */
export const ANIMATED = 'animated'
/** A montage: the blocks of its parts (engine templates outside the catalog: no copy.json picks
 * them) and the sample image their fragments show in place of the image of an insert. */
export const MONTAGE_FOOTAGE = 'montage-footage'
export const MONTAGE_CAPTIONS = 'montage-captions'
export const MONTAGE_OVERLAYS: Readonly<Record<string, string>> = {
  opener: 'montage-opener',
  panel: 'montage-panel',
  card: 'montage-card',
  sticker: 'montage-sticker',
}
const SAMPLE_IMAGE = `${ILLUSTRATIONS}/sample.png`
const SVG = /<svg\b[^>]*?\bviewBox="([^"]+)"[^>]*>([\s\S]*)<\/svg>/

/** What writing a page needs: the project, the probe runner (the length of an animated loop),
 * the download of a photo by URL, the folder relative paths start from, and REELFORGE_GSAP_PATH. */
export interface Writing {
  scope: Scope
  runner: Runner
  download: Download | null
  cwd: string
  gsap?: string | undefined
}

/** The folder of the HyperFrames page of a format and of its project files. */
export function pages(format: string): string {
  return join(PACKAGE, 'formats', format, NAME)
}

const read = (path: string): string => readFileSync(path, 'utf8')

export function copyProjectFiles(project: string, format: string, cwd: string): void {
  for (const name of PROJECT_FILES) copyFileSync(join(pages(format), name), abs(pypath.join(project, name), cwd))
}

/** The brand slot of a block: the logo, if the brand pack has one, and the name (Brand.header). */
export function header(scope: Scope): string {
  return unmarked(`<div class="brand"><svg class="mark" aria-hidden="true"><use href="#mark" /></svg><span class="display">${escape(scope.brand.name, false)}</span></div>`, scope)
}

/** The logo as <symbol id="mark">, drawn once per page; nothing without a mark (Brand.symbol). */
export function symbol(pack: Brand, cwd: string): string {
  if (pack.mark === null) return ''
  let text: string
  try {
    text = pypath.readText(abs(pack.mark, cwd))
  } catch (error) {
    throw new brands.BrandError(`${pack.mark}: cannot be read (${py.strerror(error)})`)
  }
  const found = SVG.exec(text)
  if (!found) throw new brands.BrandError(`${pack.mark}: the mark is an SVG with its viewBox`)
  const inner = py.strip(dedent(found[2]!.replace(/^\n+|\n+$/g, '')))
  return `<symbol id="mark" viewBox="${found[1]}">\n${indent(inner, '  ')}\n</symbol>\n`
}

/** The @font-face rules of the brand pack's fonts, in the <style> of a page: hyperframes render
 * embeds only the fonts declared there. A range of weights is a variable font. */
export function fontFaces(pack: Brand): string {
  return pack.fonts
    .map((font) => {
      const lines = [`font-family: '${font.family}';`, `font-weight: ${font.weight};`]
      if (font.stretch) lines.push(`font-stretch: ${font.stretch};`)
      const kind = py.strip(font.weight).includes(' ') ? 'woff2-variations' : 'woff2'
      lines.push(`src: url('assets/fonts/${pypath.name(font.file)}') format('${kind}');`)
      return '@font-face {\n' + indent(lines.join('\n'), '  ') + '\n}\n'
    })
    .join('')
}

/** The fragment of a block with the poses in place of the roles; without a presenter, without the
 * elements that show her. */
export function staged(source: string, scope: Scope): string {
  const presenter = scope.brand.presenter
  if (presenter === null) {
    for (const shown of SHOWN) source = source.replace(shown, '')
    return source
  }
  return sub(PRESENTER_IMAGE, source, (m) => `${PRESENTER}/${presenters.pose(presenter, m[1]!)}.png`)
}

/** A HyperFrames template of a block in a format (html, css, js or json); empty if none. The
 * image format falls back on the carousel's html and css. */
export function template(block: Block, format: string, suffix: string, scope: Scope): string {
  if (format === 'image' && (suffix === 'html' || suffix === 'css')) {
    if (!pypath.isFile(join(block.folder, NAME, `image.${suffix}`))) format = 'carousel'
  }
  return part(block, NAME, format, suffix, scope)
}

/** The fragment of the block of the slide, with the presenter poses of the brand pack. */
export function fragment(slide: PyDict, format: string, scope: Scope): string {
  return staged(template(scope.catalog.get(slide.get('kind')), format, 'html', scope), scope)
}

/** The blocks of the slides, once each, in the order they appear. */
export function blocksOf(slides: readonly PyDict[], scope: Scope): Block[] {
  const names: Array<py.Py> = []
  for (const slide of slides) {
    if (!slide.has('kind')) throw new PyException('KeyError', "'kind'")
    const kind = slide.get('kind')!
    if (!names.some((name) => py.equal(name, kind))) names.push(kind)
  }
  return names.map((name) => scope.catalog.get(name))
}

/** Writes the page, with REELFORGE_GSAP_PATH staged as assets/gsap.min.js in place of the CDN. */
function writePage(project: string, source: string, writing: Writing): void {
  const local = writing.gsap
  const target = abs(project, writing.cwd)
  if (local && source.includes(GSAP_URL)) {
    const asset = 'assets/gsap.min.js'
    try {
      mkdirSync(join(target, 'assets'), { recursive: false })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw new RenderError(`REELFORGE_GSAP_PATH: cannot stage GSAP: ${py.oserror(error, join(target, 'assets'))}`)
    }
    try {
      copyFileSync(abs(local, writing.cwd), join(target, asset))
    } catch (error) {
      throw new RenderError(`REELFORGE_GSAP_PATH: cannot stage GSAP: ${py.oserror(error, local)}`)
    }
    source = replaceOnce(source, GSAP_URL, asset)
  }
  writeFileSync(join(target, 'index.html'), source)
}

/** The page of the format with the fragments in their place and, once per block, its CSS inside
 * :where([data-block="…"]) and its script; then the fonts and the logo of the brand pack and, in
 * every block, the brand slot. The fixed texts of the page in the content language. */
export function assemble(format: string, used: readonly Block[], parts: readonly string[], scope: Scope, cwd: string, page: string | null = null): string {
  const lang = scope.language
  let source = language.localized(page || read(join(pages(format), 'index.html')), lang)
  const styles = used
    .map((block) => {
      const css = template(block, format, 'css', scope)
      return css ? indent(`:where([data-block="${block.name}"]) {\n` + indent(css, '  ') + '}\n', '      ') : ''
    })
    .join('')
  const scripts = used.map((block) => indent(template(block, format, 'js', scope), '      ')).join('')
  const shown = parts.map((part) => indent(part, '      ')).join('')
  const pack = scope.brand
  source = unmarked(source, scope)
  source = replaceOnce(source, STYLES, STYLES + styles)
  source = replaceOnce(source, PARTS, PARTS + shown)
  source = replaceOnce(source, SCRIPTS, SCRIPTS + scripts)
  source = replaceOnce(source, FONTS, indent(fontFaces(pack), '      '))
  source = replaceOnce(source, SYMBOL, indent(symbol(pack, cwd), '      '))
  const brandSlot = header(scope)
  for (const slot of HEADERS) source = source.split(slot).join(brandSlot)
  if (used.some((block) => block.name === 'scene3d') && pack.three !== null) source = withThree(source, scope)
  return source
}

/** The page with the import map of the models and the runtime that draws them, before its
 * </head> and its </body>. */
export function withThree(source: string, scope: Scope): string {
  const models = scope.brand.three!
  const imports = new Map<string, py.Py>([['three', `./${THREE_ASSETS}/three.module.js`]])
  for (const [name, file] of models.imports) imports.set(name, `./${THREE_ASSETS}/brand/${file}`)
  const head =
    '    <script type="importmap">' +
    py.dumps(new Map([['imports', imports]]), undefined, true).replaceAll('<', '\\u003c') +
    '</script>\n' +
    '    <script>\n' +
    '      window.__hf = window.__hf || {};\n' +
    '      window.__hf.buildReady = window.__hf.buildReady || {};\n' +
    '      window.__hf.buildReady.reelforgeThree = new Promise(\n' +
    '        (resolve) => (window.__reelforgeThreeReady = resolve)\n' +
    '      );\n' +
    '    </script>\n'
  const body = `    <script type="module" src="./${THREE_ASSETS}/runtime.mjs"></script>\n`
  return replaceOnce(replaceOnce(source, '</head>', head + '  </head>'), '</body>', body + '  </body>')
}

/** The composition variables of the blocks with the values of the post (those the post does not
 * have keep the sample value, in the content language), in the attribute of the page and in the
 * elements that show them (data-var-text). */
export function withVariables(source: string, used: readonly Block[], post: PyDict, scope: Scope): string {
  const variables = new Map<string, Map<string, py.Py>>()
  for (const block of used) {
    for (const variable of block.variables) {
      if (variables.has(variable.id)) continue
      variables.set(
        variable.id,
        new Map<string, py.Py>([
          ['id', variable.id],
          ['type', variable.type],
          ['label', language.localized(variable.label, scope.language)],
          ['default', language.localized(variable.default, scope.language)],
        ]),
      )
    }
  }
  for (const variable of variables.values()) {
    const id = variable.get('id') as string
    const value = post.has(id) ? post.get(id)! : variable.get('default')!
    variable.set('default', value)
    const shown = new RegExp(`(data-var-text="${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*>)[^<]*(<)`)
    const text = htmlEscape(value, false)
    source = sub(shown, source, (m) => `${m[1]}${text}${m[2]}`)
  }
  const attribute = escape(py.dumps([...variables.values()]), true)
  return sub(VARIABLES, source, () => `data-composition-variables='${attribute}'`, 1)
}

/** The fragment of a slide at its start in the Scene Plan, with its number «n/N». */
export function numbered(source: string, planned: compose.CarouselSlide, total: bigint): string {
  source = sub(SECTION_START, source, (m) => `${m[1]}${g(planned.start)}${m[2]}`, 1)
  return sub(COUNT, source, (m) => `${m[1]}${planned.number}/${total}${m[2]}`, 1)
}

const rootDuration = (source: string, seconds: Num, count = 1): string => sub(ROOT_DURATION, source, (m) => `${m[1]}${g(seconds)}"`, count)

/** The slides of the carousel from its Scene Plan, each in its order, at its second, with its
 * number «n/N»; then the duration; then the project of each animated slide. */
export async function writeCarousel(project: string, post: PyDict, plan: compose.CarouselPlan, writing: Writing): Promise<void> {
  const { scope, cwd } = writing
  const slides = plan.slides.map((planned) => planned.slide)
  const used = blocksOf(slides, scope)
  const filling = fill(scope, 'carousel', abs(project, cwd), post, writing.download)
  const total = compose.carouselTotal(plan)
  const parts = plan.slides.map((planned) => numbered(written(scope.catalog.get(planned.block), fragment(planned.slide, 'carousel', scope), planned.slide, filling), planned, total))
  let source = withVariables(assemble('carousel', used, parts, scope, cwd), used, post, scope)
  source = rootDuration(source, compose.carouselSeconds(plan))
  writePage(project, source, writing)
  rmSync(abs(pypath.join(project, ANIMATED), cwd), { recursive: true, force: true })
  for (const [n, planned] of plan.slides.entries()) {
    const image = planned.slide.has('image') ? py.str(planned.slide.get('image')) : ''
    // Any block that shows the first frame of an animated image gets its animated slide.
    const shown = `${ILLUSTRATIONS}/${escape(image)}${POSTER}`
    if (isAnimated(image) && parts[n]!.includes(shown)) await writeAnimated(project, post, planned, parts[n]!, image, writing)
  }
}

/** The project of an animated slide (animated/<n>/, with the files and the assets of the
 * carousel): the slide alone, with its image as a looping video in place of the first frame, for
 * as long as the loop. */
async function writeAnimated(project: string, post: PyDict, planned: compose.CarouselSlide, filled: string, image: string, writing: Writing): Promise<void> {
  const { scope, cwd } = writing
  const loop = abs(pypath.join(project, ILLUSTRATIONS, image + LOOP), cwd)
  const seconds = pypath.isFile(loop) ? await duration(loop, writing.runner) : LOOP_MIN
  const shown = `${ILLUSTRATIONS}/${escape(image)}${POSTER}`.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const poster = new RegExp(`<img\\b([^>]*?)\\ssrc="${shown}"([^>]*?)\\s*/?>`)
  const src = `${ILLUSTRATIONS}/${escape(image)}${LOOP}`
  let found = false
  const frame0 = sub(
    poster,
    filled,
    (m) => {
      found = true
      return `<video${m[1]} id="animated-image" src="${src}" muted playsinline data-start="0" data-duration="${g(seconds)}"${m[2]}></video>`.replaceAll(' alt=""', '')
    },
    1,
  )
  if (!found) throw new RenderError(`${project}: slide ${planned.number} has no place for the animated ${image}`)
  const block = scope.catalog.get(planned.block)
  const frame = timeFrame(frame0, planned.block, seconds)
  let source = withVariables(assemble('carousel', [block], [frame], scope, cwd), [block], post, scope)
  source = rootDuration(source, seconds)
  const target = pypath.join(project, ANIMATED, String(planned.number))
  mkdirSync(abs(target, cwd), { recursive: true })
  for (const name of PROJECT_FILES) copyFileSync(abs(pypath.join(project, name), cwd), abs(pypath.join(target, name), cwd))
  copyTree(abs(pypath.join(project, 'assets'), cwd), abs(pypath.join(target, 'assets'), cwd))
  writePage(target, source, writing)
}

/** The standalone image: the carousel's 4:5 shell with one static frame and no navigation. */
export function writeImage(project: string, post: PyDict, plan: compose.ImagePlan, writing: Writing): void {
  const { scope, cwd } = writing
  const block = scope.catalog.get(plan.block)
  // Existing brand-pack fills expect a carousel or reel context: the still-slide variant.
  const filling = fill(scope, 'carousel', abs(project, cwd), post, writing.download)
  const slide = plan.slide
  let frame = written(block, fragment(slide, 'image', scope), slide, filling)
  frame = timeFrame(frame, plan.block, plan.seconds)
  let page = read(join(pages('carousel'), 'index.html'))
  const styles = indent(read(join(pages('image'), 'image.css')), '      ')
  page = replaceOnce(page, '    </style>', `${styles}    </style>`)
  let source = withVariables(assemble('image', [block], [frame], scope, cwd, page), [block], post, scope)
  source = rootDuration(source, plan.seconds)
  writePage(project, source, writing)
}

/** A sound of the Scene Plan as HyperFrames mixes it: on its track and, if it has one, with the
 * id the HyperFrames app gave its element. */
interface Clip {
  sound: Sound
  track: number
  hfId: string | null
}

/** The track and the element id of a sound of `block`, from its reel.json; null without. */
export function trackOf(block: Block, sound: Sound, scope: Scope): [number, string | null] | null {
  const data = pyjson.loads(template(block, 'reel', 'json', scope) || '{}')
  if (!py.isDict(data)) throw new PyException('AttributeError', `'${py.isList(data) ? 'list' : 'object'}' object has no attribute 'get'`)
  const sounds = data.has('sounds') ? data.get('sounds') : new Map()
  const found = py.isDict(sounds) ? sounds.get(sound.id) : undefined
  if (!py.isDict(found) || typeof found.get('track') !== 'bigint') return null
  const id = found.get('hf_id')
  return [Number(found.get('track')), id === undefined || id === null ? null : py.str(id)]
}

/** The line that says a sound of `block` has no track in its reel.json. */
export function untracked(block: Block, sound: Sound): string {
  return `${join(block.folder, NAME, 'reel.json')}: the sound «${sound.id}» has no HyperFrames track (sounds.<id>.track)`
}

function mixing(block: Block, sound: Sound, scope: Scope): [number, string | null] {
  const found = trackOf(block, sound, scope)
  if (found === null) throw new RenderError(untracked(block, sound))
  return found
}

/** A sound of the Scene Plan as a HyperFrames clip: an <audio> at its time, on its track. */
function clip(mixed: Clip): string {
  const sound = mixed.sound
  const id = mixed.hfId ? `data-hf-id="${mixed.hfId}" ` : ''
  const fades = ([['in', sound.fadeIn], ['out', sound.fadeOut]] as const)
    .filter(([, seconds]) => seconds !== null)
    .map(([name, seconds]) => ` data-fade-${name}="${g(seconds!)}"`)
    .join('')
  return `<audio ${id}id="${escape(sound.id)}" class="clip" data-start="${g(sound.at)}" data-duration="${g(sound.seconds)}" data-track-index="${mixed.track}" src="${escape(sound.src)}" data-volume="${g(sound.volume)}"${fades}></audio>\n`
}

type TalkingScene = NonNullable<compose.ReelScene['presenter']>
type Talking = TalkingScene['pose']
type Patch = Talking['mouths'][number][1]

/** `value` as a percentage of `whole`, to 3 decimals. */
const share = (value: number, whole: number): string => `${g(roundTo(100 * value / whole, 3))}%`
const roundTo = (x: number, digits: number): number => round(x, digits)

/** The style that puts a patch where its fit file puts it, in fractions of the pose. */
function placed(patch: Patch, pose: Talking): string {
  return `left:${share(patch.x, pose.width)};top:${share(patch.y, pose.height)};width:${share(patch.w, pose.width)};height:${share(patch.h, pose.height)}`
}

/** The mouth patches of a talking pose, each where its fit file puts it. */
function mouthPatches(pose: Talking): string {
  return pose.mouths.map(([viseme, mouth]) => `<img data-viseme="${viseme}" src="${escape(`${PRESENTER}/${mouth.src}`)}" style="${placed(mouth, pose)}" alt="">`).join('')
}

/** The presenter of the fragment of a talking scene: the pose in a wrapper that bobs with the
 * mouth patches over it; the visemes and the bob of the scene in her data, for talk.js. Her first
 * viseme is at the start of the scene, the number the Scene Plan has (ReelForge's int 0 for the
 * first scene, where packages/assets-read keeps a float). */
function talking(source: string, scene: TalkingScene, start: Num): string {
  const mouths = mouthPatches(scene.pose)
  const visemes = escape(compact(scene.visemes.map(([at, viseme], n) => [n === 0 ? start : at, viseme]) as py.Json))
  const bob = escape(compact(scene.bob as py.Json))
  const data = ` data-talking data-frame="${g(scene.bobFrame)}" data-visemes="${visemes}" data-bob="${bob}"`
  return sub(TALKING, source, (m) => `${m[1]}${data}><div class="talk">${m[2]}<div class="mouths">${mouths}</div></div></div>`, 1)
}

/** Where the <div> whose content starts at `inside` closes. */
function closingDiv(source: string, inside: number): number {
  let depth = 1
  const tags = /<(\/?)div\b/g
  tags.lastIndex = inside
  for (let tag = tags.exec(source); tag; tag = tags.exec(source)) {
    depth += tag[1] ? -1 : 1
    if (!depth) return tag.index
  }
  throw new RenderError('unclosed <div>')
}

/** The talking presenter of a scene with pose changes: inside her bobbing wrapper, the pose she
 * starts in and each pose she switches to, each with its own mouths, in a wrapper that pops; the
 * changes in her data, for poses.js. */
function posed(source: string, scene: TalkingScene): string {
  const talk = source.indexOf(TALK) + TALK.length
  const closing = closingDiv(source, talk)
  const pose = /src="assets\/presenter\/([\w-]+)\.png"/.exec(source.slice(talk))![1]!
  const alternates = new Map<string, Talking>()
  for (const [, found] of scene.poses) if (found.pose !== pose && !alternates.has(found.pose)) alternates.set(found.pose, found)
  for (const [, found] of scene.poses) if (found.pose !== pose) alternates.set(found.pose, found)
  const swaps = [...alternates]
    .map(([name, found]) => `<div class="pose pose--swap" data-pose="${escape(name)}"><img src="assets/presenter/${escape(name)}.png" alt=""><div class="mouths">${mouthPatches(found)}</div></div>`)
    .join('')
  const changes = escape(compact(scene.poses.map(([at, found]) => [at, found.pose]) as py.Json))
  source = `${source.slice(0, talk)}<div class="pop"><div class="pose" data-pose="${escape(pose)}">${source.slice(talk, closing)}</div>${swaps}</div>${source.slice(closing)}`
  return replaceOnce(source, ' data-talking', ` data-talking data-poses="${changes}"`)
}

/** The talking presenter with the eyelid patch of each pose she blinks in, before its mouths;
 * the blinks of the scene in her data, for blink.js. */
function blinking(source: string, scene: TalkingScene): string {
  const blink = scene.blink!
  const poses = new Map<string, Talking>([[scene.pose.pose, scene.pose]])
  for (const [, found] of scene.poses) poses.set(found.pose, found)
  for (const [name, eyelids] of blink.eyelids) {
    const layer = `<div class="eyelids" data-pose="${escape(name)}"><img src="${escape(`${PRESENTER}/${eyelids.src}`)}" style="${placed(eyelids, poses.get(name)!)}" alt=""></div>`
    const pose = source.indexOf(`data-pose="${escape(name)}">`)
    const mouths = source.indexOf('<div class="mouths">', Math.max(pose, 0))
    if (mouths < 0) throw new RenderError('substring not found')
    source = source.slice(0, mouths) + layer + source.slice(mouths)
  }
  const times = escape(compact(blink.times as py.Json))
  return replaceOnce(source, ' data-talking', ` data-talking data-blinks="${times}" data-blink="${g(blink.duration)}"`)
}

/** The page with the style and the script of a part of the talking presenter at the top of the
 * styles and the scripts of the blocks. */
function withAssets(page: string, name: string): string {
  const reel = pages('reel')
  const styles = indent(read(join(reel, `${name}.css`)), '      ')
  const script = indent(read(join(reel, `${name}.js`)), '      ')
  return replaceOnce(replaceOnce(page, STYLES, STYLES + styles), SCRIPTS, SCRIPTS + script)
}

/** The HyperFrames composition of a Scene Plan of the reel: each scene in the fragment of its
 * block at its start and for its length, the wipe of each cut; then every sound as a clip, in the
 * order of their tracks, the Voiceover on a track above all the others; then the duration. */
export function writeReel(project: string, post: PyDict, plan: compose.ReelPlan, writing: Writing): void {
  const { scope, cwd } = writing
  const slides = plan.scenes.map((scene) => scene.slide)
  const used = blocksOf(slides, scope)
  const filling = fill(scope, 'reel', abs(project, cwd), post, writing.download)
  let page = read(join(pages('reel'), 'index.html'))
  const parts: string[] = []
  for (const scene of plan.scenes) {
    let source = written(scope.catalog.get(scene.block), fragment(scene.slide, 'reel', scope), scene.slide, filling)
    const times = `data-start="${g(scene.start)}" data-duration="${g(scene.seconds)}"`
    if (scene.presenter) source = talking(source, scene.presenter, scene.start)
    if (scene.presenter && scene.presenter.poses.length) source = posed(source, scene.presenter)
    if (scene.presenter && scene.presenter.blink) source = blinking(source, scene.presenter)
    parts.push(sub(TIMES, source, () => times, 1))
  }
  const cut = read(join(pages('reel'), 'cut.html'))
  for (const found of plan.cuts) parts.push(cut.split('data-start="0"').join(`data-start="${g(found.start)}"`).split('--color-action').join(`--color-${found.colour}`))
  const musicTrack = plan.musicAfterCuts ? CUT_TRACK + 1 : CUT_TRACK
  const music: Clip | null = plan.music ? { sound: plan.music, track: musicTrack, hfId: MUSIC_ID } : null
  const clips: Clip[] = [
    ...(music ? [music] : []),
    ...plan.scenes.flatMap((scene) =>
      scene.sounds.map((sound) => {
        const [track, hfId] = mixing(scope.catalog.get(scene.block), sound, scope)
        return { sound, track, hfId }
      }),
    ),
    ...plan.cuts.filter((found) => found.whoosh).map((found) => ({ sound: found.whoosh!, track: CUT_TRACK, hfId: WHOOSH_ID })),
  ]
  if (plan.voiceover) {
    const tracks = [...[page, ...parts].join('').matchAll(TRACK)].map((m) => Number(m[1])).concat(clips.map((c) => c.track))
    clips.push({ sound: plan.voiceover, track: 1 + Math.max(...tracks), hfId: null })
  }
  // A stable sort by track, as Python's.
  clips.sort((a, b) => a.track - b.track)
  if (plan.scenes.some((scene) => scene.presenter)) page = replaceOnce(withAssets(page, 'talk'), HOP, TALKING_HOP)
  if (plan.scenes.some((scene) => scene.presenter && scene.presenter.poses.length)) page = withAssets(page, 'poses')
  if (plan.scenes.some((scene) => scene.presenter && scene.presenter.blink)) page = withAssets(page, 'blink')
  // The music keeps the indentation it had in the page, so the projects do not change.
  const audio = clips.map((c) => (c === music ? '      ' : '') + clip(c))
  let source = assemble('reel', used, [...parts, ...audio], scope, cwd, page)
  source = rootDuration(withVariables(source, used, post, scope), plan.seconds, 0)
  writePage(project, source, writing)
}

/** The HyperFrames composition of a montage: the footage as one <video> from 0 to its end (muted
 * when the reel has its Voiceover, the cleaned voice of the same cuts), the overlays in the
 * fragments of their blocks at their times, a caption per group with its words, then the music
 * of the brand pack, if the plan has it, and the Voiceover as clips on tracks above all the
 * others, and the duration. */
export function writeMontage(project: string, post: PyDict, plan: compose.ReelPlan, writing: Writing): void {
  const { scope, cwd } = writing
  const page = read(join(pages('reel'), 'index.html'))
  const footage = plan.footage!
  const video = montagePart(MONTAGE_FOOTAGE, 0n, footage.seconds, scope)
  const sound = footage.audio ? ' data-has-audio="true"' : ' muted'
  const parts = [replaceOnce(video, ' playsinline', ` playsinline${sound}`)]
  for (const overlay of plan.overlays ?? []) parts.push(overlaid(overlay, scope))
  const captions = plan.captions ?? []
  for (const group of captions) {
    const spoken = group.words.map((word) => `<span class="caption-word" data-at="${g(word.start)}" data-on="0">${escape(word.text, false)}</span>`).join('')
    const source = montagePart(MONTAGE_CAPTIONS, group.start, round(group.end - group.start, 2), scope)
    parts.push(replaceOnce(source, '<!-- words -->', spoken))
  }
  const names = [MONTAGE_FOOTAGE, ...(plan.overlays ?? []).map((overlay) => MONTAGE_OVERLAYS[overlay.kind]!), ...(captions.length ? [MONTAGE_CAPTIONS] : [])]
  const used = [...new Set(names)].map((name) => makeBlock({ name }))
  const audio: string[] = []
  const tracks = [...[page, ...parts].join('').matchAll(TRACK)].map((m) => Number(m[1]))
  if (plan.music) {
    audio.push(clip({ sound: plan.music, track: 1 + Math.max(...tracks), hfId: MUSIC_ID }))
    tracks.push(1 + Math.max(...tracks))
  }
  if (plan.voiceover) audio.push(clip({ sound: plan.voiceover, track: 1 + Math.max(...tracks), hfId: null }))
  let source = assemble('reel', used, [...parts, ...audio], scope, cwd, page)
  source = rootDuration(withVariables(source, used, post, scope), plan.seconds, 0)
  writePage(project, source, writing)
}

/** The fragment of a montage block at `start` for `seconds`. */
function montagePart(name: string, start: Num, seconds: Num, scope: Scope): string {
  const source = template(makeBlock({ name }), 'reel', 'html', scope)
  return sub(TIMES, source, () => `data-start="${g(start)}" data-duration="${g(seconds)}"`, 1)
}

/** The fragment of an overlay of a montage: the opener with the bars of its voice message, an
 * insert with its image, its zoom and the site of its source. */
export function overlaid(overlay: Overlay, scope: Scope): string {
  const name = MONTAGE_OVERLAYS[overlay.kind]
  if (name === undefined) throw new PyException('KeyError', py.repr(overlay.kind))
  let source = montagePart(name, overlay.start, overlay.seconds, scope)
  const fields = overlay.fields
  if (overlay.kind === 'opener') {
    const levels = (fields.get('levels') ?? []) as number[]
    const bars = levels.map((level) => `<span class="bar" style="height: ${round(level * 100, 0)}%"></span>`).join('')
    const elapsed = `0:${String(Math.min(59, round(overlay.seconds, 0))).padStart(2, '0')}`
    return replaceOnce(replaceOnce(source, '<!-- bars -->', bars), '<!-- elapsed -->', elapsed)
  }
  const image = `${ILLUSTRATIONS}/${escape(py.str(fields.get('image')))}`
  source = replaceOnce(source, SAMPLE_IMAGE, image)
  const site = fields.get('site')
  const tagged = py.truthy(site) ? `<span class="tag">${escape(py.str(site), false)}</span>` : ''
  source = replaceOnce(source, '<!-- site -->', tagged)
  const side = fields.get('side')
  if (py.truthy(side)) source = replaceOnce(source, `data-block="${name}"`, `data-block="${name}" data-side="${py.str(side)}"`)
  const zoom = fields.get('zoom')
  if (py.isDict(zoom) && zoom.size) {
    const data = ` data-zoom="${g(zoom.get('scale') as Num)}" data-zoom-x="${g(zoom.get('x') as Num)}" data-zoom-y="${g(zoom.get('y') as Num)}"`
    source = replaceOnce(source, `data-block="${name}"`, `data-block="${name}"${data}`)
  }
  return source
}

export const PREVIEW_SIZE = 1080

/** A still of one model of the brand pack: the page in `project` with the staged models; the
 * caller captures it (three_preview). The controls must already be checked. */
export function writePreview(project: string, model: string, controls: PyDict, writing: Writing): void {
  const { scope, cwd } = writing
  const target = abs(project, cwd)
  rmSync(target, { recursive: true, force: true })
  mkdirSync(target, { recursive: true })
  for (const name of PROJECT_FILES) copyFileSync(join(pages('carousel'), name), join(target, name))
  const slide = new Map<string, py.Py>([
    ['kind', 'scene3d'],
    ['instances', [new Map<string, py.Py>([['id', model], ['model', model], ['controls', controls]])]],
  ])
  stagedThree(project, new Map([['slides', [slide]]]), scope, cwd)
  const data = scene3d.sceneData(slide, 'carousel', scope)
  const page =
    '<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="utf-8">\n' +
    `    <script src="${GSAP_URL}"></script>\n` +
    '    <style>\n      html, body { margin: 0; background: transparent; }\n      #root { position: absolute; inset: 0; }\n      canvas { position: absolute; inset: 0; width: 100%; height: 100%; }\n    </style>\n  </head>\n  <body>\n' +
    `    <div id="root" data-composition-id="main" data-start="0" data-duration="1"\n      data-width="${PREVIEW_SIZE}" data-height="${PREVIEW_SIZE}">\n` +
    `      <canvas data-scene="${escape(py.dumps(data), true)}"></canvas>\n` +
    '    </div>\n    <script>\n      window.__timelines = window.__timelines || {};\n' +
    "      window.__timelines['main'] = gsap.timeline({ paused: true }).set({}, {}, 1);\n" +
    '    </script>\n  </body>\n</html>\n'
  writePage(project, withThree(page, scope), writing)
}
