/**
 * The brand pack: brand.toml in the brand folder (`folders.brand` of reelforge.toml) says
 * everything that belongs to the brand (ReelForge's brand.py, its configuration and validation).
 * Paths are relative to the project root, the folder of reelforge.toml. If the file or a field is
 * missing it stops with `BrandError`.
 *
 *     [identity]
 *     name = "Forgia"                      # the name in the brand slot of every block
 *     mark = "brand/mark.svg"              # optional: the logo, an SVG with its viewBox
 *
 *     [style]
 *     tokens = "brand/tokens.css"          # the CSS variables of colours and texts
 *     sfx = "brand/audio/sfx"              # optional: project effects
 *     music = "brand/audio/music"          # optional: project MP3 tracks of the reel
 *
 *     [style.sfx_roles]                    # optional, filenames relative to style.sfx
 *     sticker = "my-chime.wav"
 *
 *     [style.fonts.display]                # the titles; [style.fonts.body] for the text
 *     family = "Mona Sans Variable"
 *     file = "node_modules/…/mona-sans-latin-wdth-normal.woff2"
 *     weight = "200 900"
 *     stretch = "75% 125%"                 # optional
 *
 *     [presenter]                          # optional
 *     folder = "brand/presenter"           # one folder per outfit
 *     base_outfit = "base"
 *     poses = ["present", "hello", …]
 *     expressions = [["angry", …], …]      # one list per expression sheet
 *     [presenter.roles]                    # the pose a block asks for by role
 *     [presenter.talking]                  # the talking poses of each outfit, each with its
 *                                          # mouth-fit-<pose>.json
 *
 *     [blocks] folder, [models] folder, default, closing, examples   # optional
 *     [cover] art = "package.module"       # optional: read as a name, never imported here
 *     [facts]                              # optional: the extra fields of the facts
 *     [knowledge]                          # optional: the project files the skills read
 *     [[assets.required]]                  # optional: file, blocks
 *     [layouts.<block>]                    # optional: the layout variants of a block
 *     [variety] compositions = 3           # optional
 *     [three]                              # optional: three.ts
 *     [preset]                             # optional: read with reelforge.toml (config.ts)
 *
 * The blocks and models of the brand pack and the module of `cover.art` are Python code that
 * stays in ReelForge: their folders and names are read, never loaded.
 */

import { ConfigError } from './errors.ts'
import { CORE, FIELD_TYPES } from './facts.ts'
import { filled, isDict, isInt, isList, sorted, str, strerror, within, type Py, type PyDict } from './py.ts'
import { isAbsolute, isFile, join, normal, readText, relativeTo, resolve } from './pypath.ts'
import { loads as jsonLoads } from './pyjson.ts'
import * as three from './three.ts'
import { loads, TOMLDecodeError } from './toml.ts'
import { BRAND_FILE } from './config.ts'

export const FILE = BRAND_FILE
/** The two fonts of the models: the titles (`.display`) and the text. */
export const FONT_ROLES = ['display', 'body'] as const
/** The known keys of [knowledge], with what the skills expect in the file. Others are allowed. */
export const KNOWLEDGE: Record<string, string> = {
  voice: 'voice and tone of the page (defaults to texts.voice)',
  lessons: 'what worked and what did not, from the numbers of the published posts',
  swipe: 'the hooks that work now in the niche, to try',
  niche: 'the niche: who the page talks to, the field and its roles',
  hook_examples: 'examples of good and bad hooks of the page',
  image_library: 'the folder of the approved images, reusable across posts',
  presenter_character: 'who the presenter is: look, character, how she speaks',
  prepare_post: "the project's rules for the post flow: sources, model fields, next steps",
  copy_rules: "the project's rules on texts: what a post never says, what a type must hold",
  calendar: 'the publishing order of the posts, to find the neighbours of a post',
  images: "the project's rules for images: where they may appear, how they are saved",
  meme_library: 'the folder of the approved memes (defaults to image_library)',
  presenter_guide: "the presenter's outfits, poses and expressions, and when to use each",
  presenter_prompts: "prompts of the presenter's outfit, expression, mouth and eyelid sheets",
  reel_taste: "the page's decisions on how its reels look: presenter, camera, cuts",
  reel_calibration: 'reference reels already judged, with why they pass or must be redone',
  direction_decisions: 'the direction proposals the user accepted or rejected, and why',
  accounts: 'the accounts watched for the swipe file, with the date of the last study',
  speech_voice: "the presenter's synthetic voice settings, TOML (speech-voice.toml)",
  speech_notes: 'notes on the spoken voice: respellings, names kept on screen',
  speech_bench: 'the test sentences for a new speech model, one per line with a code',
}
/** A key of [knowledge]: letters, digits and «_», like a TOML bare key without «-». */
export const KNOWLEDGE_KEY = /^[a-z][a-z0-9_]*$/
/** The name of a layout variant: the data-layout attribute the brand pack's CSS selects. */
export const LAYOUT_NAME = /^[a-z][a-z0-9-]*$/
/** The fit file of a talking pose in its outfit folder, written by `reelforge mouths`. */
export const MOUTH_FIT = (pose: string): string => `mouth-fit-${pose}.json`

/** The brand pack is missing, unreadable or lacks a field: the message says which. */
export class BrandError extends ConfigError {}

export interface Font {
  role: string
  family: string
  file: string
  weight: string
  stretch: string | null
}

/** The presenter: one folder per outfit, one PNG per pose or expression. */
export interface Presenter {
  folder: string
  base_outfit: string
  poses: string[]
  expression_sheets: string[][]
  roles: Map<string, string>
  talking: Map<string, string[]>
}

/** A file the template of the brand pack needs, and the block kinds of the slides that show it
 * (empty: every slide). */
export interface RequiredAsset {
  file: string
  blocks: string[]
}

/** The brand pack, with the fields of ReelForge's Brand in their order; `art` is the name of the
 * module of `cover.art`, as written. */
export interface Brand {
  folder: string
  name: string
  mark: string | null
  tokens: string
  fonts: Font[]
  sfx: string | null
  music: string | null
  presenter: Presenter | null
  blocks: string | null
  models: string | null
  default_model: string | null
  closing: string | null
  examples: string | null
  art: string | null
  facts: Map<string, string>
  knowledge: Map<string, string>
  sfx_roles: Map<string, string>
  required_assets: RequiredAsset[]
  layouts: Map<string, Map<string, string[]>>
  min_compositions: bigint | null
  three: three.Three | null
}

/** The expressions of all the sheets, in order. */
export function expressions(presenter: Presenter): string[] {
  return presenter.expression_sheets.flat()
}

/** The fit file of a talking pose: where its mouth patches go on the pose. */
export function fitFile(presenter: Presenter, outfit: string, pose: string): string {
  return join(presenter.folder, outfit, MOUTH_FIT(pose))
}

/** The brand pack of the folder `folder`, with paths relative to the root `root`; `warn` gets
 * the lines ReelForge prints on stderr. */
export function load(folder: string, root: string, warn: (line: string) => void = (line) => process.stderr.write(line + '\n')): Brand {
  const file = join(folder, FILE)
  let data: PyDict
  try {
    data = loads(readText(file))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new BrandError(`${file} is missing: the brand pack gives name, tokens and fonts, and optionally a mark`)
    }
    if ((error as NodeJS.ErrnoException).code) throw new BrandError(`${file}: cannot be read (${strerror(error)})`)
    if (error instanceof TOMLDecodeError) throw new BrandError(`${file}: not valid TOML (${error.message})`)
    throw error
  }

  const table = (...keys: string[]): PyDict | null => {
    let found: Py | undefined = data
    for (const key of keys) found = isDict(found) ? found.get(key) : undefined
    return isDict(found) ? found : null
  }
  const text = (where: string[], key: string, meaning: string): string => {
    const value = table(...where)?.get(key)
    if (!filled(value)) throw new BrandError(`${file}: ${[...where, key].join('.')} is missing (${meaning}), a string`)
    return value
  }
  const path = (where: string[], key: string, meaning: string): string => join(root, text(where, key, meaning))
  const optional = (where: string[], key: string): string | null => {
    const value = table(...where)?.get(key)
    return filled(value) ? value : null
  }
  const folderOf = (name: string): string | null =>
    table(name) === null ? null : path([name], 'folder', `the folder of the ${name} of the brand pack`)
  const optionalPath = (where: string[], key: string): string | null => {
    const found = optional(where, key)
    return found ? join(root, found) : null
  }

  const fonts = FONT_ROLES.map((role) => ({
    role,
    family: text(['style', 'fonts', role], 'family', 'the font family'),
    file: path(['style', 'fonts', role], 'file', 'the woff2 file of the font'),
    weight: text(['style', 'fonts', role], 'weight', 'the font weights'),
    stretch: optional(['style', 'fonts', role], 'stretch'),
  }))
  if (optional(['style'], 'sfx') && !(table('style') ?? new Map()).has('sfx_roles')) {
    warn(
      `${file}: built-in effects are omitted until explicit [style.sfx_roles] entries map roles to your files; add an empty [style.sfx_roles] table to opt out`,
    )
  }
  const style = table('style') ?? new Map<string, Py>()
  // In the order ReelForge evaluates them, so the first error is the same; then in the order of
  // its fields.
  const name = text(['identity'], 'name', 'the brand name')
  const mark = optionalPath(['identity'], 'mark')
  const tokens = path(['style'], 'tokens', 'the file of the CSS tokens')
  const sfx = optionalPath(['style'], 'sfx')
  const music = optionalPath(['style'], 'music')
  const roles = sfxRoles(file, style.has('sfx_roles') ? style.get('sfx_roles') : new Map(), optionalPath(['style'], 'sfx'))
  return {
    folder,
    name,
    mark,
    tokens,
    fonts,
    sfx,
    music,
    presenter: presenter(file, table('presenter'), root),
    blocks: folderOf('blocks'),
    models: folderOf('models'),
    default_model: optional(['models'], 'default'),
    closing: optional(['models'], 'closing'),
    examples: optionalPath(['models'], 'examples'),
    art: optional(['cover'], 'art'),
    facts: facts(file, table('facts') ?? new Map()),
    knowledge: knowledge(file, data.has('knowledge') ? data.get('knowledge') : new Map(), root),
    sfx_roles: roles,
    required_assets: requiredAssets(file, data.get('assets'), root),
    layouts: layouts(file, data.get('layouts')),
    min_compositions: variety(file, data.get('variety')),
    three: threeOf(file, data.get('three'), root),
  } satisfies Record<keyof Brand, unknown> as Brand
}

/** The [variety] table: `compositions`, a whole number from 2. */
function variety(file: string, data: Py | undefined): bigint | null {
  if (data === undefined) return null
  if (!isDict(data) || data.size !== 1 || !data.has('compositions')) {
    throw new BrandError(`${file}: variety is a table with only compositions, e.g. compositions = 3`)
  }
  const found = data.get('compositions')
  if (!isInt(found) || found < 2n) throw new BrandError(`${file}: variety.compositions is a whole number from 2`)
  return found
}

function threeOf(file: string, data: Py | undefined, root: string): three.Three | null {
  try {
    return three.load(file, data, root)
  } catch (error) {
    if (error instanceof three.ThreeError) throw new BrandError(error.message)
    throw error
  }
}

/** The [layouts.<block>] tables: per block, its variants by name, each with the slide fields it
 * needs. */
function layouts(file: string, data: Py | undefined): Map<string, Map<string, string[]>> {
  if (data === undefined) return new Map()
  const shape = 'a table per block ([layouts.<block>]) with one table per variant'
  if (!isDict(data)) throw new BrandError(`${file}: layouts is ${shape}`)
  const found = new Map<string, Map<string, string[]>>()
  for (const [block, variants] of data) {
    if (!isDict(variants)) throw new BrandError(`${file}: layouts.${block} is ${shape}`)
    const declared = new Map<string, string[]>()
    for (const [name, variant] of variants) {
      const where = `layouts.${block}.${name}`
      if (!LAYOUT_NAME.test(name)) throw new BrandError(`${file}: ${where}: a layout name is lowercase letters, digits and hyphens`)
      if (!isDict(variant)) throw new BrandError(`${file}: ${where} is a table, {} or { needs = ["value"] }`)
      const unknown = sorted([...variant.keys()].filter((key) => key !== 'needs'))
      if (unknown.length) throw new BrandError(`${file}: ${where}.${unknown[0]} is not a field: it is needs`)
      const needs = variant.has('needs') ? variant.get('needs') : []
      if (!isList(needs) || !needs.every(filled)) throw new BrandError(`${file}: ${where}.needs is a list of slide fields`)
      declared.set(name, [...(needs as string[])])
    }
    found.set(block, declared)
  }
  return found
}

/** The [[assets.required]] tables, with the paths from `root`. */
function requiredAssets(file: string, data: Py | undefined, root: string): RequiredAsset[] {
  if (data === undefined) return []
  if (!isDict(data) || [...data.keys()].some((key) => key !== 'required')) {
    throw new BrandError(`${file}: assets is a table with only \`required\`, a list of tables`)
  }
  const tables = data.has('required') ? data.get('required') : []
  if (!isList(tables) || !tables.every(isDict)) throw new BrandError(`${file}: assets.required is a list of tables ([[assets.required]])`)
  return (tables as PyDict[]).map((entry, n) => {
    const where = `${file}: assets.required[${n}]`
    const unknown = sorted([...entry.keys()].filter((key) => key !== 'file' && key !== 'blocks'))
    if (unknown.length) throw new BrandError(`${where}.${unknown[0]} is not a field: they are file and blocks`)
    const name = entry.get('file')
    if (!filled(name)) throw new BrandError(`${where}.file is missing, the path of the asset from the project root`)
    const blocks = entry.has('blocks') ? entry.get('blocks') : []
    if (!isList(blocks) || !blocks.every(filled)) throw new BrandError(`${where}.blocks is a list of block names (every slide without)`)
    return { file: join(root, name), blocks: [...(blocks as string[])] }
  })
}

/** The files of [knowledge], by key, relative to the project root: whether they exist is for
 * `info` to say. */
function knowledge(file: string, data: Py | undefined, root: string): Map<string, string> {
  if (!isDict(data)) throw new BrandError(`${file}: knowledge is a table of key = file, relative to the project`)
  const found = new Map<string, string>()
  for (const [key, value] of data) {
    if (!KNOWLEDGE_KEY.test(key)) throw new BrandError(`${file}: knowledge.${key} is not a key: lowercase letters, digits and «_»`)
    if (!filled(value)) {
      throw new BrandError(`${file}: knowledge.${key} is a file or folder relative to the project root, a non-empty string`)
    }
    found.set(key, join(root, value))
  }
  return found
}

/** The extra fields of the facts of [facts], with their type: never one of the core. */
function facts(file: string, data: PyDict): Map<string, string> {
  for (const [name, kind] of data) {
    if ((CORE as readonly string[]).includes(name)) throw new BrandError(`${file}: facts.${name} belongs to the core of the facts, not declared`)
    if (typeof kind !== 'string' || !Object.hasOwn(FIELD_TYPES, kind)) {
      throw new BrandError(`${file}: facts.${name} is «${str(kind)}», but the types are ${Object.keys(FIELD_TYPES).join(', ')}`)
    }
  }
  return new Map(data as Map<string, string>)
}

/** The presenter of [presenter], if the brand pack has one. */
function presenter(file: string, data: PyDict | null, root: string): Presenter | null {
  if (data === null) return null
  const names = (key: string, value: Py | undefined): string[] => {
    if (!isList(value) || value.length === 0 || !value.every((name) => typeof name === 'string' && name !== '')) {
      throw new BrandError(`${file}: presenter.${key} is a list of names`)
    }
    return [...(value as string[])]
  }
  for (const key of ['folder', 'base_outfit']) {
    if (!filled(data.get(key))) throw new BrandError(`${file}: presenter.${key} is missing, a string`)
  }
  const poses = names('poses', data.get('poses'))
  const sheets = data.has('expressions') ? data.get('expressions') : []
  if (!isList(sheets)) throw new BrandError(`${file}: presenter.expressions is a list of sheets`)
  const expressionSheets = sheets.map((sheet) => names('expressions', sheet))
  const roles = data.has('roles') ? data.get('roles') : new Map()
  if (!isDict(roles)) throw new BrandError(`${file}: presenter.roles is a table role = pose`)
  for (const [role, pose] of roles) {
    if (!within(pose, poses)) throw new BrandError(`${file}: presenter.roles.${role} is «${str(pose)}», which is not among presenter.poses`)
  }
  const talking = data.has('talking') ? data.get('talking') : new Map()
  if (!isDict(talking)) throw new BrandError(`${file}: presenter.talking is a table outfit = [pose, …]`)
  const found: Presenter = {
    folder: join(root, data.get('folder') as string),
    base_outfit: data.get('base_outfit') as string,
    poses,
    expression_sheets: expressionSheets,
    roles: new Map(roles as Map<string, string>),
    talking: new Map([...talking].map(([outfit, value]) => [outfit, names(`talking.${outfit}`, value)])),
  }
  for (const [outfit, chosen] of found.talking) {
    for (const pose of chosen) {
      if (!poses.includes(pose)) {
        throw new BrandError(`${file}: presenter.talking.${outfit} is «${pose}», which is not among presenter.poses`)
      }
      const fit = fitFile(found, outfit, pose)
      if (!isFile(fit)) {
        throw new BrandError(`${file}: presenter.talking.${outfit}: «${pose}» has no fit file ${fit} (cut its mouths with \`reelforge mouths\`)`)
      }
      if (!hasMouths(fit)) {
        throw new BrandError(`${file}: presenter.talking.${outfit}: «${pose}» has no mouths in ${fit} (cut them with \`reelforge mouths\`)`)
      }
    }
  }
  return found
}

/** Whether the fit file of a talking pose has its mouth patches (a non-empty `mouths`). */
function hasMouths(fit: string): boolean {
  let data: Py
  try {
    data = jsonLoads(readText(fit))
  } catch {
    return false
  }
  if (!isDict(data)) return false
  const mouths = data.get('mouths')
  return isDict(mouths) && mouths.size > 0
}

/** Optional effect roles name project files relative to style.sfx, never engine assets. */
function sfxRoles(file: string, data: Py | undefined, folder: string | null): Map<string, string> {
  if (!isDict(data)) throw new BrandError(`${file}: style.sfx_roles must be a table of role = file`)
  const found = new Map<string, string>()
  for (const [role, value] of data) {
    const wrong = `${file}: style.sfx_roles.${role} must name a file in style.sfx`
    if (!filled(value)) throw new BrandError(wrong)
    if (folder === null || isAbsolute(value) || relativeTo(resolve(join(folder, value), '/'), resolve(folder, '/')) === null) {
      throw new BrandError(wrong)
    }
    if (!isFile(join(folder, value))) throw new BrandError(`${file}: style.sfx_roles.${role}: missing file ${join(folder, value)}`)
    found.set(role, normal(value))
  }
  return found
}
