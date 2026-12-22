/**
 * `info`: the resolved project, for people and for the skills of the plugin (ReelForge's
 * info.py). A skill calls `info --json` instead of guessing paths: the configuration root, the
 * folders and the states, the page, the post types, the Provider of each kind of work, the brand
 * pack and the project files of its `[knowledge]` table, all paths absolute.
 *
 * A declared knowledge file that does not exist is `"exists": false` in the JSON and one line on
 * stderr: the command still succeeds, because a skill may be the one that writes it.
 */

import type { Brand } from './brand.ts'
import type { Texts } from './brand-texts.ts'
import { FILE, states, type Config } from './config.ts'
import { dumps, type Json } from './py.ts'
import { exists, join } from './pypath.ts'
import { schema } from './registry.ts'

export const INFO_VERSION = 1n
/** The engine version `info` reports: the ReelForge release this package reads as. */
export const ENGINE = '0.16.0'

/** The project files the skills read, by key: `voice` is the voice file of [texts] unless
 * [knowledge] declares another, then the keys of [knowledge] in the order of brand.toml. */
export function knowledge(pack: Brand, texts: Texts): Map<string, string> {
  return new Map([['voice', texts.voice], ...pack.knowledge])
}

/** What `info --json` prints. */
export interface Described {
  info_version: bigint
  engine: string | null
  root: string
  config: string
  folders: Map<string, string | null>
  states: Map<string, { name: string; path: string }>
  page: { type: string; language: string; formats: string[]; preset: Config['preset'] }
  post_types: Map<string, { model: string; facts_command: string[] | null }>
  providers: Map<string, string>
  image_providers: string[]
  provider_settings: Map<string, Map<string, string | null>>
  brand: {
    name: string
    file: string
    voice: string
    presenter: boolean
    layouts: Map<string, Map<string, string[]>>
    min_compositions: bigint | null
  }
  knowledge: Map<string, { path: string; exists: boolean }>
  reader_test: Config['reader_test']
}

/** The resolved project, as `info --json` prints it. */
export function describe(config: Config, pack: Brand, texts: Texts, engine: string = ENGINE): Described {
  const keys = ['drafts', 'approved', 'published']
  return {
    info_version: INFO_VERSION,
    engine,
    root: config.root,
    config: join(config.root, FILE),
    folders: new Map([
      ['content', config.content],
      ['renders', config.renders],
      ['examples', config.examples],
      ['brand', config.brand],
      ['reference', config.reference],
    ]),
    states: new Map(states(config).map((name, n) => [keys[n]!, { name, path: join(config.content, name) }])),
    page: { type: config.page_type, language: config.language, formats: [...config.formats], preset: config.preset },
    post_types: new Map(
      [...config.post_types].map(([name, declared]) => [
        name,
        { model: declared.model, facts_command: declared.facts_command && declared.facts_command.length ? [...declared.facts_command] : null },
      ]),
    ),
    providers: new Map(config.providers),
    image_providers: [...config.image_providers],
    provider_settings: imageSettings(config),
    brand: {
      name: pack.name,
      file: join(pack.folder, 'brand.toml'),
      voice: texts.voice,
      presenter: pack.presenter !== null,
      layouts: new Map([...pack.layouts].map(([block, variants]) => [block, new Map([...variants].map(([name, needs]) => [name, [...needs]]))])),
      min_compositions: pack.min_compositions,
    },
    knowledge: new Map([...knowledge(pack, texts)].map(([key, path]) => [key, { path, exists: exists(path) }])),
    reader_test: config.reader_test,
  }
}

/** The settings of every declared Image Provider that has some: the default's under `images`,
 * each other one under `images.<name>`. */
function imageSettings(config: Config): Map<string, Map<string, string | null>> {
  const fallback = config.providers.get('images')
  return new Map(
    [...config.image_settings_of].map(([name, settings]) => [
      name === fallback ? 'images' : `images.${name}`,
      new Map(Object.entries(settings) as Array<[string, string | null]>),
    ]),
  )
}

/** One line per declared knowledge file that does not exist. */
export function missing(found: Described): string[] {
  return [...found.knowledge]
    .filter(([, entry]) => !entry.exists)
    .map(([key, entry]) => `knowledge.${key}: ${entry.path} does not exist ([knowledge] of ${found.brand.file})`)
}

/** The resolved project for people, one line per field. */
export function text(found: Described): string {
  const lines = [
    `root: ${found.root}`,
    ...[...found.folders].filter(([, path]) => path).map(([key, path]) => `${key}: ${path}`),
    ...[...found.states].map(([key, state]) => `state ${key}: ${state.path}`),
    `page: ${found.page.type}, in ${found.page.language}, ${found.page.formats.join(', ')}`,
    ...[...found.post_types].map(
      ([name, declared]) =>
        `post type ${name}: model ${declared.model}, facts from ${declared.facts_command ? declared.facts_command.join(' ') : 'nothing'}`,
    ),
    ...[...found.providers].map(([kind, name]) => `provider ${kind}: ${name}`),
    ...(found.image_providers.length > 1 ? [`image providers: ${found.image_providers.join(', ')}`] : []),
    ...[...found.provider_settings].map(([kind, values]) => {
      const name = kind.includes('.') ? kind.slice(kind.indexOf('.') + 1) : ''
      return `provider ${kind} settings: ${settingsLine(name || found.providers.get(kind)!, values)}`
    }),
    `brand pack: ${found.brand.name}, ${found.brand.file}${found.brand.presenter ? ', with a presenter' : ', no presenter'}`,
    ...[...found.knowledge].map(([key, entry]) => `knowledge ${key}: ${entry.path}`),
  ]
  return lines.join('\n')
}

/** The settings of the Image Provider `name` for people, each by its label, the unset ones left
 * out: the variable with the key by name, never its value. */
function settingsLine(name: string, values: Map<string, string | null>): string {
  return (schema('images', name) ?? [])
    .filter((key) => values.get(key.name) !== null && values.get(key.name) !== undefined)
    .map((key) => `${key.label ?? key.name} ${values.get(key.name)}`)
    .join(', ')
}

/** `info --json`: the JSON as ReelForge prints it. */
export function json(found: Described): string {
  return dumps(found as unknown as Json, 2)
}
