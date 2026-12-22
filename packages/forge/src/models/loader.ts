/**
 * The brand pack's own models and blocks, loaded from TypeScript or JavaScript modules, and the
 * Scope that carries them (ReelForge's models._pack_models and blocks._pack_blocks/catalog_of).
 *
 * - A model is a file of the `[models] folder` of brand.toml, `<name>.ts`, `<name>.js` or
 *   `<name>.mjs`, exporting `MODEL` (made with `model()`), read in the order of the file names.
 * - A block is a folder of the `[blocks] folder`, `<name>/index.ts`, `index.js` or `index.mjs`,
 *   exporting `BLOCK` (made with `block()`), with its templates in `<name>/hyperframes/`; the
 *   block gets that folder. Folders without an index are not blocks.
 * - A module imports the public API as `@social-forge/models`, which the loader resolves to this
 *   package wherever the brand pack is; it may import its own files by relative path.
 * - The modules are loaded with jiti (pure JavaScript, no flags, any Node of the engines range or
 *   Electron), TypeScript included.
 * - A `.py` model or block with no .ts/.js/.mjs of the same name stops with
 *   `model <name> is Python: convert it to .ts` (`block <name> is Python: …`).
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createJiti } from 'jiti'
import { brand as projectBrand, brandTexts, config as projectConfig, language, py as projectPy, pyjson, type Brand, type Config, type Texts } from '../project/index.ts'
import { Catalog, FORMATS, formats, isBlock, part, SUFFIXES, templates, type Block } from './blocks/block.ts'
import type { ClipProbe } from '../media/montage.ts'
import { ENGINE as ENGINE_BLOCKS } from './blocks/index.ts'
import { ENGINE as ENGINE_MODELS } from './models/index.ts'
import { isModel, REMOVED, type Model } from './models/model.ts'
import { get } from './py.ts'
import type { CaptionRules, Scope } from './scope.ts'

const { BrandError } = projectBrand

/** The extensions of a module of a brand pack, in the order one is picked when the folder has
 * only one of them. */
export const EXTENSIONS = ['.ts', '.js', '.mjs'] as const
/** The index of a block folder. */
export const INDEX = 'index'
/** The Renderer whose layout the blocks are checked against. */
export const RENDERER = 'hyperframes'

// This package's entry, which a brand pack module imports as `@social-forge/models`: the
// TypeScript source under the tests, the built JavaScript once installed.
const ENTRY = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './index.ts' : './index.js', import.meta.url))

// The folder of this package: its modules stay cached between loads; a brand pack's are read
// again on every load, so a changed model or block is seen the next time a Scope is opened.
const PACKAGE = fileURLToPath(new URL('../..', import.meta.url))
let shared: ReturnType<typeof createJiti> | null = null

function loader(): ReturnType<typeof createJiti> {
  shared ??= createJiti(import.meta.url, {
    alias: { '@social-forge/models': ENTRY },
    fsCache: false,
    moduleCache: true,
    interopDefault: true,
  })
  return shared
}

/** Forget the brand pack modules loaded before, keeping this package's and installed ones. */
function forget(): void {
  const cache = loader().cache
  for (const key of Object.keys(cache)) {
    if (!key.startsWith(PACKAGE) && !key.includes('/node_modules/')) delete cache[key]
  }
}

function entries(folder: string): string[] {
  try {
    return projectPy.sorted(readdirSync(folder))
  } catch {
    return []
  }
}

const isFile = (path: string): boolean => {
  try {
    return statSync(path).isFile()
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

/** The one module `stem` (.ts, .js or .mjs) in `folder`; null when there is none. A `python`
 * module there and no other stops: it is to convert. */
function moduleOf(kind: 'model' | 'block', name: string, folder: string, stem: string, python: string, warn: Warn): string | null {
  const found = EXTENSIONS.map((extension) => `${stem}${extension}`).filter((file) => isFile(join(folder, file)))
  if (found.length > 1) throw new BrandError(`${join(folder, stem)}: ${kind} ${name} has ${found.join(' and ')}, keep one`)
  const hasPython = isFile(join(folder, python))
  if (found.length === 1) {
    // A pack converted file by file keeps its Python beside the twin: said once, then ignored.
    if (hasPython) {
      const shown = (file: string) => (kind === 'model' ? `${basename(folder)}/${file}` : `${basename(dirname(folder))}/${name}/${file}`)
      warn(`${shown(python)} ignored: ${shown(found[0]!)} is used`)
    }
    return join(folder, found[0]!)
  }
  if (hasPython) throw new BrandError(`${kind} ${name} is Python: convert it to .ts`)
  return null
}

/** Where a loader prints a line that does not stop it. */
export type Warn = (line: string) => void
const stderrWarn: Warn = (line) => void process.stderr.write(line + '\n')

/** The message of an error a module threw while loading, on one line. */
function oneLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return message.split('\n')[0]!
}

async function imported(file: string): Promise<Record<string, unknown>> {
  try {
    return (await loader().import(file)) as Record<string, unknown>
  } catch (error) {
    const removed = error as { name?: string; field?: string }
    if (removed?.name === 'RemovedField' && removed.field && Object.hasOwn(REMOVED, removed.field)) {
      throw new BrandError(`${file}: Model(${removed.field}=…) is the old style, ${removed.field} is gone: ${REMOVED[removed.field]}`)
    }
    throw new BrandError(`${file}: cannot be loaded (${oneLine(error)})`)
  }
}

/** The exports of one brand pack module (`.ts`, `.js` or `.mjs`), loaded as the models and blocks
 * are: BrandError `<file>: cannot be loaded (…)` when it throws. */
export async function loadModule(file: string): Promise<Record<string, unknown>> {
  return imported(file)
}

/** The models of the `folder` of a brand pack, one per file with `MODEL`, in the order of the
 * file names. */
export async function loadModels(folder: string, warn: Warn = stderrWarn): Promise<Model[]> {
  forget()
  const stems: string[] = []
  for (const name of entries(folder)) {
    if (!isFile(join(folder, name)) || name.endsWith('.d.ts')) continue
    const extension = [...EXTENSIONS, '.py'].find((candidate) => name.endsWith(candidate))
    if (!extension) continue
    const stem = name.slice(0, -extension.length)
    if (!stems.includes(stem)) stems.push(stem)
  }
  const files = stems.map((stem) => moduleOf('model', stem, folder, stem, `${stem}.py`, warn)).filter((file): file is string => file !== null)
  const found: Model[] = []
  for (const file of projectPy.sorted(files)) {
    const module = await imported(file)
    const model = module.MODEL
    if (!isModel(model)) throw new BrandError(`${file}: a brand pack model has MODEL, a Model`)
    if ([...ENGINE_MODELS.values()].some((engine) => engine.name === model.name)) throw new BrandError(`${file}: «${model.name}» is already an engine model`)
    found.push(model)
  }
  return found
}

/** A brand pack block, with the file it was loaded from. */
interface Loaded {
  block: Block
  file: string
}

/** The blocks of the `folder` of a brand pack, by folder name, each with its folder. */
export async function loadBlocks(folder: string, warn: Warn = stderrWarn): Promise<Map<string, Loaded>> {
  forget()
  const found = new Map<string, Loaded>()
  for (const name of entries(folder)) {
    const inside = join(folder, name)
    if (!isDir(inside)) continue
    const file = moduleOf('block', name, inside, INDEX, '__init__.py', warn)
    if (file === null) continue
    const module = await imported(file)
    const block = module.BLOCK
    if (!isBlock(block)) throw new BrandError(`${file}: a brand pack block has BLOCK, a Block`)
    found.set(name, { block: { ...block, folder: inside }, file })
  }
  return found
}

const AUDIO = /<audio\b/i

/** What a brand pack block written before the Renderer boundary must change, in one line; null
 * if nothing (ReelForge's blocks.older_layout and HyperFrames.block_problem). */
export function olderLayout({ block, file }: Loaded, scope: Scope): string | null {
  const name = block.folder.split('/').pop()!
  const target = templates(block, RENDERER)
  const old = projectPy.sorted(
    [...FORMATS, 'image'].flatMap((format) => SUFFIXES.map((suffix) => `${format}.${suffix}`)).filter((file) => isFile(join(block.folder, file))),
  )
  if (old.length) return `${block.folder}: the templates of the block «${name}» (${old.join(', ')}) are in the old place, move them into ${target}/`
  if (typeof block.sounds === 'function') {
    return `${file}: BLOCK.sounds of the block «${name}» is a function, the old style: list its sounds there as Sound(...), and the times that follow the scene in offsets=`
  }
  for (const format of [...formats(block, RENDERER), 'image']) {
    const path = join(target, `${format}.html`)
    if (isFile(path) && AUDIO.test(readFileSync(path, 'utf8'))) {
      return `${path}: the block «${name}» has an <audio> in its template, the old style: declare the sound in BLOCK.sounds as Sound(...) and its track in ${RENDERER}/reel.json`
    }
  }
  const mixing = join(target, 'reel.json')
  if (block.sounds.length && !isFile(mixing)) {
    const ids = block.sounds.map((sound) => sound.id).join(', ')
    return `${mixing}: missing, and the block «${name}» has sounds (${ids}): give each its HyperFrames track there, as {"sounds": {"<id>": {"track": <n>}}}`
  }
  for (const sound of block.sounds) {
    const tracks = pyjson.loads(part(block, RENDERER, 'reel', 'json', scope) || '{}')
    const entry = get(get(tracks, 'sounds', new Map()), sound.id, null)
    if (!(entry instanceof Map) || !(typeof entry.get('track') === 'bigint' || typeof entry.get('track') === 'boolean')) {
      return `${mixing}: the sound «${sound.id}» has no HyperFrames track (sounds.<id>.track)`
    }
  }
  return null
}

/** The catalog with the brand pack blocks `found`: the built-in blocks and its own. A brand pack
 * block in an older layout, with the name of a built-in block or whose Block has another name
 * stops with BrandError. */
export function catalogOf(folder: string | null, found: ReadonlyMap<string, Loaded>, scope: Scope): Catalog {
  if (folder === null) return new Catalog(ENGINE_BLOCKS)
  for (const loaded of found.values()) {
    const problem = olderLayout(loaded, scope)
    if (problem) throw new BrandError(problem)
  }
  for (const [name, { block }] of found) {
    if (ENGINE_BLOCKS.has(name)) throw new BrandError(`${join(folder, name)}: «${name}» is already an engine block, pick another name`)
    if (block.name !== name) throw new BrandError(`${join(folder, name)}: its BLOCK is called «${block.name}»`)
  }
  return new Catalog(new Map([...ENGINE_BLOCKS, ...[...found].map(([name, { block }]) => [name, block] as const)]))
}

/** What a Scope is made of. `blocks` and `models` are what the brand pack's folders loaded
 * (loadBlocks, loadModels), or the error they stopped with, which the Scope throws when the
 * catalog or the models are first read. */
export interface ScopeValues {
  config: Config
  brand: Brand
  texts: Texts
  blocks?: ReadonlyMap<string, Loaded> | Error
  models?: readonly Model[] | Error
  captionRules?: CaptionRules | null
  clips?: ClipProbe | null
}

/** A Scope of values already read. */
export function makeScope(values: ScopeValues): Scope {
  let catalog: Catalog | Error | undefined
  const scope: Scope = {
    config: values.config,
    brand: values.brand,
    texts: values.texts,
    language: values.config.language as language.Language,
    captionRules: values.captionRules ?? null,
    clips: values.clips ?? null,
    get catalog(): Catalog {
      if (catalog === undefined) {
        const blocks = values.blocks ?? new Map()
        try {
          catalog = blocks instanceof Error ? blocks : catalogOf(values.brand.blocks, blocks, scope)
        } catch (error) {
          catalog = error as Error
        }
      }
      if (catalog instanceof Error) throw catalog
      return catalog
    },
    get models(): readonly Model[] {
      const models = values.models ?? []
      if (models instanceof Error) throw models
      return models
    },
  }
  return scope
}

export interface OpenOptions {
  /** The folder relative paths of reelforge.toml are read from (the start, by default). */
  cwd?: string
  captionRules?: CaptionRules | null
  /** The clip probe of a montage (ffprobe by default). */
  clips?: ClipProbe | null
  /** Where the warnings of brand.toml and a `.py` ignored beside its twin are said: stderr, by
   * default, as ReelForge prints them. */
  warn?: Warn
}

/** The Scope of the project found from `start` (the folder of reelforge.toml or one below):
 * reelforge.toml, the brand pack and its texts, and its models and blocks loaded. A broken
 * reelforge.toml or brand.toml stops here (ConfigError, BrandError); a brand pack model or block
 * that does not load stops when the models or the catalog are first read, as in ReelForge. */
export async function openScope(start: string, options: OpenOptions = {}): Promise<Scope> {
  const config = projectConfig.load(start, options.cwd ?? start)
  const brand = projectBrand.load(config.brand, config.root, options.warn ?? stderrWarn)
  const texts = brandTexts.load(config.brand)
  const settle = async <T>(work: () => Promise<T>): Promise<T | Error> => {
    try {
      return await work()
    } catch (error) {
      return error as Error
    }
  }
  const blocks = brand.blocks === null ? new Map<string, Loaded>() : await settle(() => loadBlocks(brand.blocks!, options.warn))
  const models = brand.models === null ? [] : await settle(() => loadModels(brand.models!, options.warn))
  return makeScope({ config, brand, texts, blocks, models, captionRules: options.captionRules ?? null, clips: options.clips ?? null })
}
