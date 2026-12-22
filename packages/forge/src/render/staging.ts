/**
 * What a HyperFrames project holds besides its page (ReelForge's hyperframes.py): the tokens,
 * fonts and effects of the brand pack (`base`), the cover, the presenter poses, the illustrations
 * and the Three.js models of the Scene Plan's sources, the sounds of the reel and the mouth and
 * eyelid patches of a talking presenter, each in its place under assets/.
 *
 *     assets/tokens.css, base.css, fonts/<font>    # base: the brand pack, its font stacks
 *     assets/sfx/…, assets/.reelforge-sfx.json     # the effects copied, and which copies are ours
 *     assets/art.svg, cover.css                    # the cover
 *     assets/presenter/<pose>.png, mouths/, eyelids/   # the outfit of the post
 *     assets/illustrations/<image>(.loop.mp4, .poster.png)
 *     assets/three/three.module.js, runtime.mjs, brand/…
 *     assets/music.mp3, assets/voice.wav
 */

import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compose, stageCover, three as composeThree } from '../compose/index.ts'
import { animation, type Runner } from '../media/index.ts'
import { isAnimated, type PyDict, type Scope, type Sound } from '../models/index.ts'
import { brand as brands, py, pyjson, pypath, type Brand } from '../project/index.ts'
import { fnmatch, replaceOnce } from './text.ts'

/** The folder of this package: its formats/, assets/ and three/ are ReelForge's, byte for byte. */
export const PACKAGE = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
/** The engine runtime that draws the Three.js models in a page (ReelForge's three/runtime.mjs). */
export const RUNTIME = join(PACKAGE, 'three', 'runtime.mjs')
/** Fonts, reset and brand, the same in all the formats; the font stacks come from the brand pack. */
export const BASE_CSS = join(PACKAGE, 'assets', 'base.css')
export const FONT_STACKS = '/* font stacks */\n'
const FONT_STACK = /^\s*--font-(display|body):/

/** Where the reel project keeps the sounds of its Scene Plan. */
export const MUSIC_ASSET = 'assets/music.mp3'
export const VOICE_ASSET = 'assets/voice.wav'
/** Where the project of a montage keeps its footage. */
export const FOOTAGE_ASSET = 'assets/footage.mp4'
export const EFFECTS = 'assets/sfx'
/** Where a project keeps the presenter poses of its Scene Plan; the blocks name them there. */
export const PRESENTER = 'assets/presenter'
/** Where a post with a 3D scene finds the Three.js models of the brand pack. */
export const THREE_ASSETS = 'assets/three'
/** The files of an outfit folder that are not poses (packages/presenter's SHEETS). */
export const SHEETS = ['foglio.*', 'espressioni-*', 'mouth-sheet-*', 'mouth-fit-*', 'eyelid-sheet-*']
/** The looping video and the first frame of an animated illustration, beside it (ReelForge's
 * blocks.LOOP and POSTER; not exported by packages/models). */
export const LOOP = '.loop.mp4'
export const POSTER = '.poster.png'
/** Where the HyperFrames project keeps the illustrations of an explainer. */
export const ILLUSTRATIONS = 'assets/illustrations'

/** Path(path).absolute(): from `cwd` when relative, nothing resolved. */
export const abs = (path: string, cwd: string): string => (pypath.isAbsolute(path) ? pypath.normal(path) : pypath.join(cwd, path))

/** shutil.copy: the bytes and the mode. */
export function copy(source: string, target: string): void {
  copyFileSync(source, target)
}

/** shutil.copytree(source, target, ignore=shutil.ignore_patterns(*patterns)), symlinks followed. */
export function copyTree(source: string, target: string, patterns: readonly string[] = []): void {
  mkdirSync(target, { recursive: true })
  for (const name of readdirSync(source).sort()) {
    if (patterns.some((pattern) => fnmatch(name, pattern))) continue
    const from = join(source, name)
    const to = join(target, name)
    if (statSync(from).isDirectory()) copyTree(from, to, patterns)
    else copy(from, to)
  }
}

const digest = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex')
const isSymlink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink()
  } catch {
    return false
  }
}
const isDir = (path: string): boolean => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** The font stacks of the models, with only the loaded files (Brand.font_stacks). */
export function fontStacks(pack: Brand): string {
  return ':root {\n' + pack.fonts.map((font) => `  --font-${font.role}: '${font.family}', sans-serif;\n`).join('') + '}\n'
}

/** What every project copies, of a post or promotional: tokens and fonts of the brand pack,
 * reset and brand, the effects. */
export function base(project: string, pack: Brand, cwd: string): void {
  const fonts = pypath.join(project, 'assets/fonts')
  mkdirSync(abs(fonts, cwd), { recursive: true })
  // The font stacks of the tokens may have system fallbacks the renderer does not have: base.css
  // has its own, with only the loaded files.
  const tokens = py.splitlines(pypath.readText(abs(pack.tokens, cwd))).filter((line) => !FONT_STACK.test(line))
  writeFileSync(abs(pypath.join(project, 'assets/tokens.css'), cwd), tokens.join('\n') + '\n')
  writeFileSync(abs(pypath.join(project, 'assets/base.css'), cwd), replaceOnce(readFileSync(BASE_CSS, 'utf8'), FONT_STACKS, fontStacks(pack)))
  for (const font of pack.fonts) copy(abs(font.file, cwd), abs(pypath.join(fonts, pypath.name(font.file)), cwd))
  effects(abs(project, cwd), pack.sfx === null ? null : abs(pack.sfx, cwd))
}

/** The effects of the brand pack in assets/sfx: only unchanged copies of ours are retired; the
 * project's own clips and replacements are not ours (ReelForge's `_effects`). */
export function effects(project: string, source: string | null): void {
  const folder = join(project, EFFECTS)
  const manifest = join(project, 'assets/.reelforge-sfx.json')
  if ([dirname(folder), folder, manifest].some(isSymlink)) throw new brands.BrandError(`${folder}: effect staging paths must not be symlinks`)
  const safe = (name: string): string | null => {
    if (pypath.isAbsolute(name)) return null
    const parts = pypath.parts(name)
    if (!parts.length || parts.includes('..')) return null
    const ancestors = parts.map((_, n) => parts.slice(0, n + 1).join('/'))
    if (['.', ...ancestors].some((part) => isSymlink(join(folder, part)))) return null
    return join(folder, ...parts)
  }
  const owned = existsSync(manifest) ? (pyjson.loads(readFileSync(manifest, 'utf8')) as py.PyDict) : new Map<string, py.Py>()
  for (const [name, fingerprint] of owned) {
    const target = safe(name)
    if (fingerprint !== null && target && isFile(target) && digest(target) === fingerprint) unlinkSync(target)
  }
  const dirs = [...owned].filter(([, fingerprint]) => fingerprint === null).map(([name]) => name)
  // sorted by depth, deepest first; a stable sort keeps the manifest's order among equals.
  dirs.sort((a, b) => pypath.parts(b).length - pypath.parts(a).length)
  for (const name of dirs) {
    const target = safe(name)
    if (target && isDir(target) && !readdirSync(target).length) rmdirSync(target)
  }
  const staged = new Map<string, string | null>()
  for (const original of source ? walk(source) : []) {
    const name = pypath.relativeTo(original, source!)!
    const target = safe(name)
    if (isFile(original) && target && !existsSync(target)) {
      if (!existsSync(folder)) mkdirSync(folder)
      const parents = pypath.parents(name).slice(0, -1).reverse()
      for (const parent of parents) {
        const directory = join(folder, parent)
        if (!existsSync(directory)) {
          mkdirSync(directory)
          // A null fingerprint records a directory created by staging.
          staged.set(parent, null)
        }
      }
      copy(original, target)
      staged.set(name, digest(target))
    }
  }
  if (staged.size) writeFileSync(manifest, py.dumps(staged, undefined, true) + '\n')
  else rmSync(manifest, { force: true })
  // rmdir never removes project clips, symlinks or nonempty directories.
  if (isDir(folder) && !isSymlink(folder) && !readdirSync(folder).length) rmdirSync(folder)
}

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** sorted(folder.rglob("*")): every file and folder under `folder`, in Path order. */
function walk(folder: string): string[] {
  const found: string[] = []
  const visit = (at: string): void => {
    for (const name of readdirSync(at)) {
      const path = pypath.join(at, name)
      found.push(path)
      if (isDir(path) && !isSymlink(path)) visit(path)
    }
  }
  visit(folder)
  return found.sort(pypath.comparePaths)
}

/** The sources of a Scene Plan in the project's assets/ (`staged_sources`): the tokens, fonts and
 * effects of the brand pack with the cover art, the Three.js models, the presenter poses and the
 * illustrations. Without sources (a plan made by hand) nothing is staged; without poses the
 * presenter of a previous fill stays, and a post without illustrations to give leaves theirs. */
export async function stagedSources(project: string, post: PyDict, sources: compose.Sources | null, scope: Scope, runner: Runner, cwd: string): Promise<void> {
  if (sources === null) return
  const cover = sources.cover
  if (cover !== null) {
    base(project, scope.brand, cwd)
    await stageCover(abs(project, cwd), post, cover)
  }
  stagedThree(project, post, scope, cwd)
  if (sources.presenter !== null) {
    const target = abs(pypath.join(project, PRESENTER), cwd)
    rmSync(target, { recursive: true, force: true })
    copyTree(abs(sources.presenter.folder, cwd), target, SHEETS)
  }
  if (sources.illustrations !== null) {
    const illustrations = abs(pypath.join(project, ILLUSTRATIONS), cwd)
    rmSync(illustrations, { recursive: true, force: true })
    if (sources.illustrations.length) mkdirSync(illustrations, { recursive: true })
    for (const image of sources.illustrations) {
      const staged = join(illustrations, pypath.name(image))
      copy(abs(image, cwd), staged)
      if (isAnimated(pypath.name(image))) await animation(staged, staged + LOOP, staged + POSTER, runner)
    }
  }
}

/** The footage of a montage in FOOTAGE_ASSET of the project, linked when it can be (the same
 * disk: it is large) or copied; without one, not even the copy of a previous fill. */
export function stagedFootage(project: string, footage: compose.FootageTrack | null | undefined, cwd: string): void {
  const target = abs(pypath.join(project, FOOTAGE_ASSET), cwd)
  rmSync(target, { force: true })
  if (!footage) return
  mkdirSync(dirname(target), { recursive: true })
  try {
    linkSync(abs(footage.src, cwd), target)
  } catch {
    copyFileSync(abs(footage.src, cwd), target)
  }
}

/** Whether a slide of the post is a 3D scene (blocks/scene3d). */
export function usesThree(post: PyDict): boolean {
  const slides = post.get('slides')
  return py.isList(slides) && slides.some((slide) => py.isDict(slide) && slide.get('kind') === 'scene3d')
}

/** The Three.js models of the brand pack in assets/three, for a post with a 3D scene: the
 * library, the runtime of the engine and the folder of the models (brand/), without
 * node_modules and hidden files. Without a 3D scene nothing is staged and a previous copy goes. */
export function stagedThree(project: string, post: PyDict, scope: Scope, cwd: string): void {
  const target = abs(pypath.join(project, THREE_ASSETS), cwd)
  rmSync(target, { recursive: true, force: true })
  const models = scope.brand.three
  if (models === null || !usesThree(post)) return
  copyTree(abs(models.folder, cwd), join(target, 'brand'), composeThree.SKIPPED)
  copy(abs(models.library, cwd), join(target, 'three.module.js'))
  copy(RUNTIME, join(target, 'runtime.mjs'))
}

/** `sound` with its source copied to `asset` in the project; without it, no copy there. */
function copied(project: string, sound: Sound | null, asset: string, cwd: string): Sound | null {
  const target = abs(pypath.join(project, asset), cwd)
  if (sound === null) {
    rmSync(target, { force: true })
    return null
  }
  if (!pypath.isAbsolute(sound.src)) return sound
  mkdirSync(dirname(target), { recursive: true })
  copy(sound.src, target)
  return { ...sound, src: asset }
}

/** An effect in assets/sfx, at its path inside the brand pack's effects folder (which base
 * already copied); a source elsewhere is copied by its name if missing. */
function effect(project: string, sound: Sound, pack: Brand, cwd: string): Sound {
  if (!pypath.isAbsolute(sound.src)) return sound
  const folder = pack.sfx === null ? null : abs(pack.sfx, cwd)
  const inside = folder !== null ? pypath.relativeTo(sound.src, folder) : null
  const name = inside ?? pypath.name(sound.src)
  const target = abs(pypath.join(project, EFFECTS, name), cwd)
  if (!existsSync(target)) {
    mkdirSync(dirname(target), { recursive: true })
    copy(sound.src, target)
  }
  return { ...sound, src: `${EFFECTS}/${name}` }
}

/** The reel Scene Plan with its sounds in the project's assets/ (`staged_sounds`). A relative
 * source, the literal `src` of a block, is already a path in the project. */
export function stagedSounds(project: string, plan: compose.ReelPlan, pack: Brand, cwd: string): compose.ReelPlan {
  const scenes = plan.scenes.map((scene) => ({ ...scene, sounds: scene.sounds.map((sound) => effect(project, sound, pack, cwd)) }))
  const cuts = plan.cuts.map((cut) => ({ ...cut, whoosh: cut.whoosh ? effect(project, cut.whoosh, pack, cwd) : null }))
  const music = copied(project, plan.music, MUSIC_ASSET, cwd)
  const voiceover = copied(project, plan.voiceover, VOICE_ASSET, cwd)
  return { ...plan, scenes, cuts, music, voiceover }
}

type TalkingScene = NonNullable<compose.ReelScene['presenter']>
type Talking = TalkingScene['pose']
type Patch = Talking['mouths'][number][1]

/** The reel Scene Plan with the mouth and eyelid patches of its talking presenter in
 * assets/presenter (`staged_patches`): their sources become paths inside it. */
export function stagedPatches(project: string, plan: compose.ReelPlan, cwd: string): compose.ReelPlan {
  const wardrobe = plan.sources ? plan.sources.presenter : null
  const folder = wardrobe ? abs(wardrobe.folder, cwd) : null
  const staged = (patch: Patch): Patch => {
    const source = patch.src
    if (!pypath.isAbsolute(source)) return patch
    const inside = folder !== null ? pypath.relativeTo(source, folder) : null
    if (inside !== null) return { ...patch, src: inside }
    const target = abs(pypath.join(project, PRESENTER, pypath.name(source)), cwd)
    mkdirSync(dirname(target), { recursive: true })
    copy(source, target)
    return { ...patch, src: pypath.name(source) }
  }
  const mouths = (pose: Talking): Talking => ({ ...pose, mouths: pose.mouths.map(([viseme, patch]) => [viseme, staged(patch)] as [string, Patch]) })
  const presenter = (scene: TalkingScene | null): TalkingScene | null => {
    if (scene === null) return null
    const blink = scene.blink && { ...scene.blink, eyelids: scene.blink.eyelids.map(([name, patch]) => [name, staged(patch)] as [string, Patch]) }
    const poses = scene.poses.map(([at, pose]) => [at, mouths(pose)] as [number, Talking])
    return { ...scene, pose: mouths(scene.pose), poses, blink }
  }
  return { ...plan, scenes: plan.scenes.map((scene) => ({ ...scene, presenter: presenter(scene.presenter) })) }
}
