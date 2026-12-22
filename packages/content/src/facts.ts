/**
 * The facts of a post (ReelForge's facts.py): facts.json from the source of its post type, a
 * command of the project run from its root with the post identifier appended, its JSON on stdout
 * checked for the core (`name`, `research[]` of `{fact, url}`, the optional `inspiration[]`,
 * `site`, `photos[]`, `instagram`, `instagram_site`) and for the extra fields the brand pack
 * declares with their type (`[facts]` of brand.toml). What the research adds by hand (`research`,
 * `inspiration`, `instagram_site`) is kept from the previous facts.json. A new post starts among
 * the drafts; one already written is rewritten in the folder of its state. On any problem,
 * FactsError and no file written.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { facts as projectFacts, py, pyjson, pypath, type Config } from '@social-forge/project'
import { spawn, Timeout, type Spawn } from './checks.ts'
import { FactsError } from './errors.ts'

export const FILE = 'facts.json'
/** The fields the research writes by hand: a source that rewrites the facts keeps them. */
export const KEPT = ['research', 'inspiration', 'instagram_site'] as const
/** How long the source may take, in seconds: one may ask an API. */
export const TIMEOUT = 300
export const { FIELD_TYPES, CORE, POST_ID, postIdProblem } = projectFacts

type FieldType = keyof typeof FIELD_TYPES

/** Writes the facts.json of the post `postId` of type `postType` and returns its path; the extra
 * fields the brand pack declares (`fields`, name and type) are checked with the core. */
export function write(config: Config, postType: string, postId: string, fields: ReadonlyMap<string, string> = new Map(), runner: Spawn = spawn): string {
  const problem = postIdProblem(postId)
  if (problem) throw new FactsError(problem)
  const declared = config.post_types.get(postType)
  if (declared === undefined) {
    const names = [...config.post_types.keys()].join(', ') || 'none'
    throw new FactsError(`«${postType}» is not a post type of ${pypath.join(config.root, 'reelforge.toml')} (post_types: ${names})`)
  }
  const target = pypath.join(folderOf(config, postId), FILE)
  const previous = pypath.exists(target) ? (pyjson.loads(pypath.readText(target)) as py.PyDict) : new Map<string, py.Py>()
  let found: py.PyDict = new Map()
  if (declared.facts_command) found = fromSource(declared.facts_command, postType, postId, config.root, fields, runner)
  if (!found.has('research')) found.set('research', [])
  for (const key of KEPT) if (previous.has(key)) found.set(key, previous.get(key)!)
  mkdirSync(pypath.parent(target), { recursive: true })
  writeFileSync(target, py.dumps(found, 2))
  return target
}

/** The folder of the post, inside the folder of its state; a new post among the drafts. */
function folderOf(config: Config, postId: string): string {
  for (const state of [config.drafts, config.approved, config.published]) {
    const folder = pypath.join(config.content, state, postId)
    if (pypath.isDir(folder)) return folder
  }
  return pypath.join(config.content, config.drafts, postId)
}

function fromSource(command: readonly string[], postType: string, postId: string, root: string, fields: ReadonlyMap<string, string>, runner: Spawn): py.PyDict {
  const source = `the facts source of «${postType}»`
  const shown = [...command, postId].join(' ')
  let done
  try {
    done = runner([...command, postId], root, TIMEOUT)
  } catch (error) {
    if (error instanceof Timeout) throw new FactsError(`${source} did not finish in ${TIMEOUT} s: ${shown}`)
    if (py.isOsError(error)) throw new FactsError(`${source} does not start: ${shown} (${py.oserror(error, command[0]!)})`)
    throw error
  }
  if (done.status !== 0) {
    const said = py.strip(done.stderr) || `exit ${done.status}, without a message`
    throw new FactsError(`${source} stopped (${shown}):\n${said}`)
  }
  let found: py.Py
  try {
    found = pyjson.loads(done.stdout)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new FactsError(`${source} does not write valid JSON (${error.message})`)
    throw error
  }
  if (!py.isDict(found)) throw new FactsError(`${source} does not write a JSON object`)
  const problem = coreProblem(found) ?? fieldProblem(found, fields)
  if (problem) throw new FactsError(`the facts written by the source of «${postType}» are wrong: ${problem}`)
  return found
}

const text = (value: py.Py | undefined): boolean => typeof value === 'string' && py.strip(value) !== ''
const number = (value: py.Py | undefined): boolean => typeof value === 'bigint' || typeof value === 'number'

/** What is wrong in the core of the facts, with the field; null if it holds. */
export function coreProblem(facts: py.PyDict): string | null {
  if (!text(facts.get('name'))) return 'name is missing, the name, a non-empty string'
  const research = facts.get('research')
  if (!py.isList(research)) return 'research is missing, the list of facts with their source (even empty)'
  for (const [n, found] of research.entries()) {
    for (const key of ['fact', 'url']) if (!py.isDict(found) || !text(found.get(key))) return `research[${n}].${key} is missing or not a string`
  }
  const inspiration = facts.has('inspiration') ? facts.get('inspiration')! : []
  if (!py.isList(inspiration)) return 'inspiration is a list of references with their url (never cited)'
  for (const [n, found] of inspiration.entries()) if (!py.isDict(found) || !text(found.get('url'))) return `inspiration[${n}].url is missing or not a string`
  if (facts.has('site') && !text(facts.get('site'))) return 'site is the address of the website, a string'
  const photos = facts.has('photos') ? facts.get('photos')! : []
  if (!py.isList(photos) || !photos.every(text)) return 'photos is a list of URLs'
  const instagram = facts.get('instagram')
  if (instagram !== undefined && instagram !== null && !text(instagram)) return 'instagram is the Instagram profile, a string or null'
  if (facts.has('instagram_site')) {
    const profile = facts.get('instagram_site')
    for (const key of ['handle', 'url']) if (!py.isDict(profile) || !text(profile.get(key))) return `instagram_site.${key} is missing or not a string`
  }
  return null
}

const VALID: Record<FieldType, (value: py.Py) => boolean> = {
  string: (value) => value === null || text(value),
  strings: (value) => py.isList(value) && value.every(text),
  boolean: (value) => typeof value === 'boolean',
  points: (value) => py.isList(value) && value.every((point) => py.isList(point) && point.length === 2 && point.every(number)),
  mapping: (value) => py.isDict(value) && [...value.values()].every((item) => item === null || text(item)),
}

/** What is wrong in the extra fields the brand pack declares (`fields`, name and type), with the
 * field; null if it holds. A declared field that is missing is fine. */
export function fieldProblem(facts: py.PyDict, fields: ReadonlyMap<string, string>): string | null {
  for (const [name, kind] of fields) {
    if (facts.has(name) && !VALID[kind as FieldType](facts.get(name)!)) return `${name} is ${FIELD_TYPES[kind as FieldType]}, as the brand pack declares it`
  }
  return null
}
