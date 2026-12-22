/**
 * The contract of a block of a post (ReelForge's blocks/__init__.py): its rules, its measures and
 * how a slide is written into its fragment. Every block, built in or of a brand pack, is a Block
 * made with `block()`; its templates live in its folder, in a folder per Renderer
 * (`hyperframes/`: carousel.html, carousel.css, reel.html, reel.css, reel.js, reel.json).
 *
 * In the HTML fragments the texts are sample ones: the engine writes the post's texts in the
 * places marked by a comment (<!-- tag -->…<!-- /tag -->) and in the elements with data-var-text.
 * A fixed text of the engine is a `{{text:<key>}}` placeholder, written in the project's content
 * language. The sounds of a block are data of its Block (`sounds`, each a Sound).
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { language } from '../../project/index.ts'
import { ModelsError } from '../errors.ts'
import { contains, get, hashable, item, iter, pair, PyException, repr, split, str, text as method, truthy, typeName, type Num, type Py, type PyDict } from '../py.ts'
import { MAX_WORDS, Research, tooLong, unknownNumbers } from '../texts.ts'
import { site } from '../url.ts'
import type { Scope } from '../scope.ts'

/** The folder of the built-in blocks, with their templates: packages/models/blocks/. */
export const FOLDER = fileURLToPath(new URL('../../../blocks/', import.meta.url))
export const FORMATS = ['carousel', 'reel'] as const
/** The kinds of template of a block in a format, in the folder of each Renderer. */
export const SUFFIXES = ['html', 'css', 'js', 'json'] as const
/** The backgrounds of a slide (`theme` in copy.json) and their class in the fragments. */
export const THEME_CLASSES: Readonly<Record<string, string>> = {
  lime: 'slide--lime',
  chiaro: 'slide--light',
  nero: 'slide--ink',
  tenue: 'slide--soft',
}
export const THEME = /slide--\w+/
/** The root element of a fragment, which names its block. */
export const ROOT = /data-block="[^"]*"/
/** The places of the texts of a slide in the fragments. */
export const SLOT = /<!-- (tag|title|card|value|label|source|text|question|caption) -->([\s\S]*?)<!-- \/\1 -->/g
/** Where the HyperFrames project keeps the illustrations of an explainer. */
export const ILLUSTRATIONS = 'assets/illustrations'
/** The image of the presenter in the fragments, by role or by pose. */
export const PRESENTER_IMAGE = /assets\/presenter\/([\w-]+)\.png/
export const IMAGE_SUFFIXES = ['.png', '.jpg', '.jpeg', '.webp'] as const
/** An animated image (a GIF or a short MP4), which only the `image` block takes. */
export const ANIMATED_SUFFIXES = ['.gif', '.mp4'] as const
export const POSTER = '.poster.png'
export const LOOP = '.loop.mp4'
/** An image that already has the presenter inside (a meme). */
export const IMAGE_HAS_PRESENTER = 'image_has_presenter'

const BLOCK = Symbol.for('@social-forge/models.Block')

/** What the checks of a slide need: how to name it in the messages («slide 2 (number)»), the
 * research facts by URL, the photos of the post, the slide before, if any, the names copy.json
 * gives some fields (the title of the image of a meme is its setup) and the project. */
export interface Check {
  readonly where: string
  readonly research: Research
  readonly photos: readonly Py[]
  readonly previous: PyDict | null
  readonly names: Readonly<Record<string, string>>
  readonly scope: Scope
  /** The name of the slide's `field` in the messages: the one of copy.json. */
  name(field: string): string
}

export interface CheckOptions {
  photos?: readonly Py[]
  previous?: PyDict | null
  names?: Readonly<Record<string, string>>
}

/** Check(where, research, photos, previous, names) */
export function check(scope: Scope, where: string, research: Research, options: CheckOptions = {}): Check {
  const names = options.names ?? {}
  return {
    where,
    research,
    photos: options.photos ?? [],
    previous: options.previous ?? null,
    names,
    scope,
    name: (field) => (Object.hasOwn(names, field) ? names[field]! : field),
  }
}

/** Download a photo of the facts (a URL with a scheme): the engine gives this to the fill. */
export type Download = (url: string) => Uint8Array

/** What writing a slide into its fragment needs: the format, the project folder it goes into (for
 * the photos), the composed post and the project. */
export interface Fill {
  readonly format: string
  readonly project: string
  readonly post: PyDict
  readonly scope: Scope
  readonly download: Download | null
}

/** Fill(format, project, post) */
export function fill(scope: Scope, format: string, project: string, post: PyDict, download: Download | null = null): Fill {
  return { format, project, post, scope, download }
}

/** A sound of a block or of a format: its id, its file, how long it lasts and at which volume,
 * and when it starts, in seconds from the start of its scene. `role` selects a project effect
 * instead of `src`. The numbers keep Python's int and float apart: an int is a bigint. */
export interface Sound {
  readonly id: string
  readonly src: string
  readonly seconds: Num
  readonly volume: Num
  readonly at: Num
  readonly fadeIn: Num | null
  readonly fadeOut: Num | null
  readonly role: string | null
}

export interface SoundOptions {
  at?: Num
  fadeIn?: Num | null
  fadeOut?: Num | null
  role?: string | null
}

/** Sound(id, src, seconds, volume, at=0, fade_in=None, fade_out=None, role=None) */
export function sound(id: string, src: string, seconds: Num, volume: Num, options: SoundOptions = {}): Sound {
  return { id, src, seconds, volume, at: options.at ?? 0n, fadeIn: options.fadeIn ?? null, fadeOut: options.fadeOut ?? null, role: options.role ?? null }
}

/** A HyperFrames composition variable, with the sample value of the fragment. */
export interface Variable {
  readonly id: string
  readonly type: 'string'
  readonly label: string
  readonly default: string
}

/** variable(id, label, default) */
export function variable(id: string, label: string, sample: string): Variable {
  return { id, type: 'string', label, default: sample }
}

export type Rules = (slide: PyDict, check: Check) => string[]
export type Writer = (source: string, slide: PyDict, fill: Fill) => string
export type Seconds = (slide: PyDict, post: PyDict, scope: Scope) => Num

/** A block of the catalog. */
export interface Block {
  readonly [BLOCK]: true
  readonly name: string
  /** The background: fixed (`theme`) or the first of the preferred ones (`themes`) that differs
   * from the neighbouring slides. */
  readonly theme: string | null
  readonly themes: readonly string[]
  /** At most once in the post. */
  readonly once: boolean
  /** Can open the post: as the first slide it is the cover, in place of the model's one. */
  readonly opens: boolean
  /** The fields the slide must have, and the word limit of its texts. */
  readonly fields: readonly string[]
  readonly words: Readonly<Record<string, number>>
  /** Its own rules, after the shared ones (standardProblems); or, in `check`, all the rules. */
  readonly problems: Rules
  readonly check: Rules | null
  /** How a slide is written into the block's fragment. */
  readonly fill: Writer
  readonly variables: readonly Variable[]
  /** In the reel: the roles of the presenter poses it uses, how long its scene lasts, its sounds
   * and, by id, when those that follow the length of the scene play. */
  readonly poses: readonly string[]
  readonly seconds: Seconds | null
  readonly sounds: readonly Sound[]
  readonly offsets: (seconds: Num) => Readonly<Record<string, Num>>
  /** The folder of its templates. */
  readonly folder: string
}

export type BlockSpec = { name: string } & Partial<Omit<Block, typeof BLOCK | 'name'>>

const FIELDS = ['name', 'theme', 'themes', 'once', 'opens', 'fields', 'words', 'problems', 'check', 'fill', 'variables', 'poses', 'seconds', 'sounds', 'offsets', 'folder']

/** Block(name, …): a block, with ReelForge's defaults for what `spec` leaves out. Its folder is
 * that of the built-in block of its name unless `spec` gives one (the loader gives a brand pack
 * block its own). A copy of another block is `block({ ...other, name: 'meme', check })`. */
export function block(spec: BlockSpec): Block {
  for (const name of Object.keys(spec)) {
    if (!FIELDS.includes(name)) throw new ModelsError(`Block(${name}=…): Block has no field ${name}`)
  }
  return {
    [BLOCK]: true,
    name: spec.name,
    theme: spec.theme ?? null,
    themes: spec.themes ?? [],
    once: spec.once ?? false,
    opens: spec.opens ?? false,
    fields: spec.fields ?? [],
    words: spec.words ?? MAX_WORDS,
    problems: spec.problems ?? (() => []),
    check: spec.check ?? null,
    fill: spec.fill ?? standardFill,
    variables: spec.variables ?? [],
    poses: spec.poses ?? [],
    seconds: spec.seconds ?? null,
    sounds: spec.sounds ?? [],
    offsets: spec.offsets ?? (() => ({})),
    folder: spec.folder ?? join(FOLDER, spec.name),
  }
}

/** Whether `value` is a Block, made by `block()` of any copy of this package. */
export function isBlock(value: unknown): value is Block {
  return typeof value === 'object' && value !== null && (value as Record<symbol, unknown>)[BLOCK] === true
}

/** The folder of the block's templates for a Renderer, named after it (`hyperframes`). */
export function templates(block: Block, renderer: string): string {
  return join(block.folder, renderer)
}

/** The formats in which the block has a render for a Renderer: the carousel, the reel or both. */
export function formats(block: Block, renderer: string): string[] {
  return FORMATS.filter((format) => existsSync(join(templates(block, renderer), `${format}.html`)))
}

// The logo of a block or a page, which a brand pack without a mark leaves out (ReelForge's
// brand.py LOGO_SVG and SYMBOL_SVG).
const ASIDE = String.raw`(?:\s|<title\b[^>]*>[^<]*</title>|<desc\b[^>]*>[^<]*</desc>)*`
const LOGO = String.raw`<svg\b[^>]*>${ASIDE}<use\b[^>]*\bhref="#mark"[^>]*(?:/>|>\s*</use>)${ASIDE}</svg>`
const LOGO_SVG = new RegExp(String.raw`^[ \t]*${LOGO}[ \t]*\n|${LOGO}`, 'gm')
const SYMBOL_SVG = /^[ \t]*(?:<!--[^\n]*-->\n[ \t]*)?<svg\b[^>]*>\n[ \t]*<!-- brand symbol -->\n[ \t]*<\/svg>\n/m

/** A block or a page as it is, or, without a mark, without what shows the logo. */
export function unmarked(source: string, scope: Scope): string {
  if (scope.brand.mark !== null) return source
  return source.replace(LOGO_SVG, '').replace(SYMBOL_SVG, '')
}

/** A template of the block for a Renderer in a format (html, css, js or json); empty if there
 * is none. The fixed texts of the HTML are in the project's content language. */
export function part(block: Block, renderer: string, format: string, suffix: string, scope: Scope): string {
  const path = join(templates(block, renderer), `${format}.${suffix}`)
  if (!existsSync(path)) return ''
  const source = readFileSync(path, 'utf8')
  if (suffix !== 'html') return source
  return language.localized(unmarked(source, scope), scope.language)
}

/** A fixed text of the engine in the project's content language. */
export function fixedText(scope: Scope, key: language.TextKey): string {
  return language.text(scope.language, key)
}

/** html.escape(value, quote) of a str: AttributeError on anything else, as in Python. */
export function escape(value: Py | undefined, quote = true): string {
  let found = method(value, 'replace').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  if (quote) found = found.replaceAll('"', '&quot;').replaceAll("'", '&#x27;')
  return found
}

/** PurePath(value) takes only a str. */
export function pathText(value: Py | undefined): string {
  if (typeof value !== 'string') throw new PyException('TypeError', `argument should be a str or an os.PathLike object where __fspath__ returns a str, not '${typeName(value)}'`)
  return value
}

/** Whether the image of a slide is animated: a GIF or an MP4. */
export function isAnimated(image: Py | undefined): boolean {
  return (ANIMATED_SUFFIXES as readonly string[]).includes(suffix(pathText(image)).toLowerCase())
}

/** The file a still shows for the image of a slide: the image itself or its first frame. */
export function shownImage(image: Py | undefined): string {
  return isAnimated(image) ? (image as string) + POSTER : (image as string)
}

/** PurePath(name).suffix */
export function suffix(name: string): string {
  const last = name.replace(/\/+$/, '').split('/').pop() ?? ''
  if (last === '' || last === '.' || last === '..') return ''
  const at = last.lastIndexOf('.')
  return at > 0 && at < last.length - 1 ? last.slice(at) : ''
}

/** PurePath(name).name */
function pureName(name: string): string {
  const parts = name.split('/').filter((part) => part !== '' && part !== '.')
  return parts.length ? parts[parts.length - 1]! : ''
}

/** The rules of the image of a slide (`image`): only the name of a PNG, JPEG or WebP in the post
 * folder; with `animated`, a GIF or an MP4 too. */
export function imageProblems(slide: PyDict, where: string, animated = false): string[] {
  const image = str(item(slide, 'image'))
  if (pureName(image) !== image || image.startsWith('.')) return [`${where}: «image» is the name of a file in the post folder`]
  const allowed: readonly string[] = animated ? [...IMAGE_SUFFIXES, ...ANIMATED_SUFFIXES] : IMAGE_SUFFIXES
  if (!allowed.includes(suffix(image).toLowerCase())) {
    if (animated) return [`${where}: «image» is a PNG, a JPEG, a WebP, a GIF or an MP4`]
    return [`${where}: «image» is a PNG, a JPEG or a WebP`]
  }
  return []
}

/** Every slot of `source` written with `slotHtml`. */
export function slots(source: string, slide: PyDict, scope: Scope): string {
  return source.replace(SLOT, (_, slot: string, sample: string) => slotHtml(slot, slide, scope, sample))
}

/** The texts of the slide in their places (a missing `caption` empties its place) and the
 * background, if the slide picks one. */
export function standardFill(source: string, slide: PyDict, fill: Fill): string {
  const shown = new Map(slide)
  shown.set('caption', get(slide, 'caption', '')!)
  if (contains(slide, 'source')) shown.set('source', site(item(slide, 'source')))
  return withTheme(slots(source, shown, fill.scope), slide)
}

/** The background of the slide in place of the sample one, on the root element. */
export function withTheme(source: string, slide: PyDict): string {
  if (!contains(slide, 'theme')) return source
  const theme = item(slide, 'theme')
  hashable(theme)
  if (typeof theme !== 'string' || !Object.hasOwn(THEME_CLASSES, theme)) throw new PyException('KeyError', repr(theme))
  return source.replace(THEME, THEME_CLASSES[theme]!)
}

/** The rules of the layout a slide picks (`layout`): one of those the brand pack declares for
 * its block ([layouts.<block>] of brand.toml), with the contents that layout needs. */
export function layoutProblems(name: string, slide: PyDict, where: string, scope: Scope): string[] {
  if (!contains(slide, 'layout')) return []
  const declared = scope.brand.layouts.get(name)
  if (!declared || declared.size === 0) return [`${where}: the block «${name}» has no layouts in brand.toml ([layouts.${name}])`]
  const layout = item(slide, 'layout')
  if (typeof layout !== 'string' || !declared.has(layout)) return [`${where}: unknown layout «${str(layout)}», they are ${[...declared.keys()].join(', ')}`]
  const missing = declared.get(layout)!.filter((need) => !truthy(get(slide, need)))
  if (missing.length) return [`${where}: the layout «${layout}» needs ${missing.join(', ')}`]
  return []
}

/** The layout of the slide as data-layout on the root element (the one with data-block). */
export function withLayout(source: string, slide: PyDict): string {
  if (!contains(slide, 'layout')) return source
  const layout = escape(item(slide, 'layout'))
  return source.replace(ROOT, (found) => `${found} data-layout="${layout}"`)
}

/** The text of a place of the fragment; if the slide does not write it, the sample one stays.
 * The card shows the content of the slide: a list, a figure, an illustration or the text. */
export function slotHtml(slot: string, slide: PyDict, scope: Scope, sample = ''): string {
  if (slot !== 'card') return contains(slide, slot) ? escape(str(item(slide, slot)), false) : sample
  if (contains(slide, 'items')) {
    const rows = iter(item(slide, 'items'))
      .map((entry) => {
        const [bullet, row] = pair(entry)
        return `<li><span class="bullet">${str(bullet)}</span><span>${escape(row, false)}</span></li>`
      })
      .join('')
    return `<ul class="card list">${rows}</ul>`
  }
  if (contains(slide, 'value')) {
    const source = site(item(slide, 'source'))
    return (
      `<div class="card figure-card"><p class="figure display">${escape(item(slide, 'value'), false)}</p>` +
      `<p class="figure-label">${escape(item(slide, 'label'), false)}</p>` +
      `<p class="source">${fixedText(scope, 'source')} ${source}</p></div>`
    )
  }
  if (contains(slide, 'image')) {
    const caption = get(slide, 'caption')
    return (
      '<figure class="card illustration-card">' +
      `<img class="illustration" src="${ILLUSTRATIONS}/${escape(item(slide, 'image'))}" alt="">` +
      (truthy(caption) ? `<figcaption class="illustration-caption">${escape(caption, false)}</figcaption>` : '') +
      '</figure>'
    )
  }
  if (contains(slide, 'text')) return `<p class="card">${escape(item(slide, 'text'), false)}</p>`
  return sample
}

/** The rules a slide of this block breaks, its layout (`layout`) included. */
export function problemsOf(block: Block, slide: PyDict, check: Check): string[] {
  const found = block.check ? block.check(slide, check) : standardProblems(block, slide, check)
  return [...found, ...layoutProblems(block.name, slide, check.where, check.scope)]
}

/** The fragment `source` with the slide written into it (`fill`) and its layout, if it picks
 * one, on the root element. */
export function written(block: Block, source: string, slide: PyDict, fill: Fill): string {
  return withLayout(block.fill(source, slide, fill), slide)
}

/** How long the scene of `slide` lasts in the reel, as the block says. */
export function blockSeconds(block: Block, slide: PyDict, post: PyDict, scope: Scope): Num {
  if (!block.seconds) throw new PyException('TypeError', "'NoneType' object is not callable")
  return block.seconds(slide, post, scope)
}

/** The rules of a slide about a company, then the block's: the fields, the word limit, the
 * background, and figures only from the research facts, those of its source if it has one. */
export function standardProblems(block: Block, slide: PyDict, check: Check): string[] {
  const where = check.where
  const missing = block.fields.filter((name) => !truthy(get(slide, name)))
  if (missing.length) return [`${where}: ${missing.join(', ')} missing`]
  const problems = tooLong(slide, where, block.words)
  const theme = get(slide, 'theme')
  if (theme !== null && theme !== undefined) {
    hashable(theme)
    if (typeof theme !== 'string' || !Object.hasOwn(THEME_CLASSES, theme)) problems.push(`${where}: unknown background «${str(theme)}», they are ${Object.keys(THEME_CLASSES).join(', ')}`)
  }
  if (block.theme && theme !== null && theme !== undefined && !(typeof theme === 'string' && theme === block.theme)) problems.push(`${where}: the background is always «${block.theme}»`)
  if (contains(slide, 'source') && !check.research.has(item(slide, 'source'))) return [...problems, `${where}: the source is not among the research facts in facts.json`]
  const unknown = unknownNumbers(slide, check.research)
  if (unknown.length) problems.push(`${where}: ${unknown.join(', ')} is not in the research facts`)
  return [...problems, ...block.problems(slide, check)]
}

/** Blocks renamed in English, the engine's and the Auxio brand pack's: an old name in copy.json
 * or brand.toml stops with the new one, never guessed. */
export const RENAMED_BLOCKS: Readonly<Record<string, string>> = {
  chi: 'who',
  copertina: 'cover',
  domanda: 'question',
  fatto: 'fact',
  foto: 'photo',
  immagine: 'image',
  lista: 'list',
  numero: 'number',
  punto: 'point',
  chiusura: 'closing',
  dove: 'where',
  gancio: 'hook',
  sito: 'site',
}

/** Whether `name` is an old name of a block. */
export function isRenamed(name: Py | undefined): name is string {
  hashable(name)
  return typeof name === 'string' && Object.hasOwn(RENAMED_BLOCKS, name)
}

/** What to say about a block still called by its old name. */
export function renamedBlock(old: string): string {
  return `«${old}» is now «${RENAMED_BLOCKS[old]}»: rename it in copy.json or brand.toml`
}

/** The catalog of the project's blocks, by name: the built-in ones and those of its brand pack.
 * `get` is Python's CATALOG[name] (an old name stops with its new one, an unknown one raises
 * KeyError), `find` its CATALOG.get(name). */
export class Catalog {
  readonly blocks: ReadonlyMap<string, Block>
  constructor(blocks: ReadonlyMap<string, Block>) {
    this.blocks = blocks
  }

  has(name: Py | undefined): boolean {
    hashable(name)
    return typeof name === 'string' && this.blocks.has(name)
  }

  get(name: Py | undefined): Block {
    if (!this.has(name) && isRenamed(name)) throw new ModelsError(`the block ${renamedBlock(name)}`)
    if (!this.has(name)) throw new PyException('KeyError', repr(name ?? null))
    return this.blocks.get(name as string)!
  }

  find(name: Py | undefined): Block | undefined {
    try {
      return this.get(name)
    } catch (error) {
      if (error instanceof PyException && error.type === 'KeyError') return undefined
      throw error
    }
  }

  names(): string[] {
    return [...this.blocks.keys()]
  }
}

/** The words of a str field (`str(value).split()`). */
export const words = (value: Py | undefined): string[] => split(str(value))
