/**
 * The Page Type Presets: what each page type of `[page] type` switches, as engine data, one TOML
 * file per page type in page_types/ of this package (ReelForge's page_types/), named after it,
 * with the fields of Preset. The page types the engine accepts are the files there: adding a page
 * type is adding a file. The brand pack can override some fields with the `[preset]` table of
 * brand.toml (`resolved`); the files are read on first use.
 */

import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { filled, isDict, isList, str, type Py, type PyDict } from './py.ts'
import { comparePaths, readText } from './pypath.ts'
import { loads } from './toml.ts'

/** The folder of the preset files, next to src/ and dist/. */
export const FOLDER = fileURLToPath(new URL('../../page_types/', import.meta.url))
/** The page type of a project that does not choose one (init). */
export const DEFAULT = 'educational'
/** The formats a page can produce: the reel, the carousel and the single image. */
export const FORMATS = ['reel', 'carousel', 'image'] as const
/** The fields the [preset] table of a brand pack can override. */
export const OVERRIDABLE = ['model', 'formats', 'critiques', 'copy_rules', 'metric'] as const

/** What a page type switches: the fields of its TOML file, in that order. */
export interface Preset {
  description: string
  model: string
  post_type: string
  formats: string[]
  critiques: string[]
  copy_rules: string[]
  metric: string
}

/** The fields of Preset in their order, with their kind. */
const FIELDS: Array<[keyof Preset, 'str' | 'list']> = [
  ['description', 'str'],
  ['model', 'str'],
  ['post_type', 'str'],
  ['formats', 'list'],
  ['critiques', 'list'],
  ['copy_rules', 'list'],
  ['metric', 'str'],
]

let cached: Map<string, Preset> | undefined

/** The shipped presets by page type, in the order of their file names. */
export function presets(): Map<string, Preset> {
  if (cached) return cached
  const found = new Map<string, Preset>()
  const files = readdirSync(FOLDER).filter((file) => file.endsWith('.toml')).sort(comparePaths)
  for (const file of files) {
    const data = loads(readText(FOLDER + file))
    const preset = Object.fromEntries(FIELDS.map(([key]) => [key, data.get(key)])) as unknown as Preset
    found.set(file.slice(0, -'.toml'.length), preset)
  }
  cached = found
  return found
}

/** The page types the engine accepts: those with a preset. */
export function names(): string[] {
  return [...presets().keys()]
}

/** Whether `formats` is a list of FORMATS, not empty and without repeats. */
export function knownFormats(formats: Py | undefined): formats is string[] {
  return (
    isList(formats) &&
    formats.length > 0 &&
    formats.every((format) => typeof format === 'string' && (FORMATS as readonly string[]).includes(format)) &&
    new Set(formats).size === formats.length
  )
}

/** A preset or an override that does not hold, in one line naming the field. */
export class PresetError extends Error {}

/** The preset of `pageType`, one of names(), with the fields of `override` (the [preset] table of
 * the brand pack, as written) in place of the engine ones, a list replacing the whole list. */
export function resolved(pageType: string, override: Py | undefined = null): Preset {
  if (override === null || override === undefined) override = new Map()
  if (!isDict(override)) throw new PresetError('preset is a table of the Page Type Preset fields to override')
  const kinds = new Map(FIELDS.filter(([key]) => (OVERRIDABLE as readonly string[]).includes(key)))
  const changes: Partial<Record<keyof Preset, unknown>> = {}
  for (const [key, value] of override as PyDict) {
    const kind = kinds.get(key as keyof Preset)
    if (kind === undefined) {
      throw new PresetError(
        `preset.${key} is not a field of the Page Type Preset a brand pack overrides, which are ${[...kinds.keys()].join(', ')}`,
      )
    }
    if (key === 'formats') {
      if (!knownFormats(value)) throw new PresetError(`preset.formats is a list without repeats among ${FORMATS.join(', ')}`)
      changes.formats = [...value]
    } else if (kind === 'str') {
      if (!filled(value)) throw new PresetError(`preset.${key} is a non-empty string`)
      changes[key as keyof Preset] = value
    } else {
      if (!isList(value) || !value.every(filled)) throw new PresetError(`preset.${key} is a list of non-empty strings`)
      changes[key as keyof Preset] = [...(value as string[])]
    }
  }
  const preset = presets().get(pageType)
  if (preset === undefined) throw new PresetError(`${str(pageType)} is not a page type`)
  return { ...preset, ...changes, formats: [...((changes.formats as string[]) ?? preset.formats)] } as Preset
}
