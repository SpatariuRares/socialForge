/**
 * The Instagram profiles one Studio serves. Each profile is read like a
 * whole Studio of its own: the same `STUDIO_*` settings, its own values, so
 * its content folders, queue, buckets, account and time zone never mix with
 * another profile's.
 *
 * Without `STUDIO_PROFILES` there is one profile, `default`, read from the
 * environment exactly as Studio always did. With it, `STUDIO_PROFILES` names a
 * JSON file (absolute, or relative to where you run `npm`):
 *
 *     { "profiles": [{ "id": "spati", "label": "@spat.i00", "settings": { "STUDIO_CONTENT": "..." } }] }
 *
 * Relative paths in `settings` resolve against the file's folder. Secrets
 * never go in the file: a profile's `STUDIO_R2_ACCESS_KEY_ID`,
 * `STUDIO_R2_SECRET_ACCESS_KEY` and `STUDIO_INSTAGRAM_TOKEN` come from the
 * environment under the profile's name (`STUDIO_R2_ACCESS_KEY_ID_SPATI`).
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { IDEA_LAKE_PATHS } from '../shared/setup'

export interface ProfileConfig {
  /** Lowercase letters, digits, `-` and `_`: it names the profile in URLs and secrets. */
  id: string
  /** The name the profile selector shows. */
  label: string
  /** The profile's settings, read like environment variables. */
  env: NodeJS.ProcessEnv
  /** The folder relative paths of the settings resolve against. */
  cwd: string
}

export const LEGACY_PROFILE = 'default'
const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/
const SECRETS = ['STUDIO_R2_ACCESS_KEY_ID', 'STUDIO_R2_SECRET_ACCESS_KEY', 'STUDIO_INSTAGRAM_TOKEN']

/** The name of a profile's secret in the environment: `STUDIO_INSTAGRAM_TOKEN_AUXIO_IT` for `auxio-it`. */
export const secretName = (name: string, id: string) => `${name}_${id.toUpperCase().replace(/-/g, '_')}`

/** Settings that give one session's secrets, or say where Studio keeps its files: none of them sets a profile up. */
const SESSION_ONLY = /^STUDIO_(APP_DATA|R2_ACCESS_KEY_ID|R2_SECRET_ACCESS_KEY|INSTAGRAM_TOKEN)(_[A-Z0-9_]+)?$/

/** The Idea Lake paths (`STUDIO_IDEAS`, `STUDIO_IDEAS_VAULT`…): on their own they only prefill the Idea Lake of the profiles set up in Studio. */
const IDEA_LAKE_VARIABLES = new Set(IDEA_LAKE_PATHS.map((path) => path.variable))

/**
 * Whether the environment sets the profiles up (`STUDIO_PROFILES` or any
 * other `STUDIO_*` setting), overriding the profiles kept by Studio. Without
 * them Studio starts with the profiles set up inside it, none on a first run.
 * The Idea Lake paths alone set nothing up: Settings offers them as the
 * defaults of a profile's Idea Lake.
 */
export const envManaged = (env: NodeJS.ProcessEnv): boolean =>
  Object.keys(env).some((name) => name.startsWith('STUDIO_') && env[name] !== undefined && !SESSION_ONLY.test(name) && !IDEA_LAKE_VARIABLES.has(name))

/** The profiles of `env`. Throws on a profiles file it cannot use. */
export function profilesFromEnv(env: NodeJS.ProcessEnv, cwd: string): ProfileConfig[] {
  const file = env.STUDIO_PROFILES?.trim()
  if (!file) {
    const account = env.STUDIO_INSTAGRAM_ACCOUNT?.trim().replace(/^@/, '')
    return [{ id: LEGACY_PROFILE, label: account ? `@${account}` : 'Studio', env, cwd }]
  }
  const fail = (message: string): never => {
    throw new Error(`STUDIO_PROFILES: ${message}`)
  }
  const path = resolve(cwd, file)
  let text = ''
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    fail(`cannot read ${path}`)
  }
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    fail(`${file} is not valid JSON`)
  }
  const list = (data as { profiles?: unknown } | null)?.profiles
  if (!Array.isArray(list) || list.length === 0) fail(`${file} lists no profile`)

  const ids = new Set<string>()
  return (list as unknown[]).map((entry) => {
    const fields = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    const id = typeof fields.id === 'string' ? fields.id : ''
    if (!ID.test(id)) fail(`"${id}" is not a profile id (lowercase letters, digits, - and _)`)
    if (ids.has(id)) fail(`two profiles are called ${id}`)
    ids.add(id)
    const settings = (typeof fields.settings === 'object' && fields.settings !== null ? fields.settings : {}) as Record<string, unknown>
    const own: NodeJS.ProcessEnv = {}
    for (const [name, value] of Object.entries(settings)) {
      if (!name.startsWith('STUDIO_') || name === 'STUDIO_PROFILES') fail(`profile ${id}: ${name} is not a Studio setting (STUDIO_*)`)
      if (SECRETS.includes(name)) {
        fail(`profile ${id}: keep ${name} out of the profiles file, set ${secretName(name, id)} in the environment`)
      }
      if (typeof value !== 'string') fail(`profile ${id}: ${name} must be a string`)
      own[name] = value as string
    }
    for (const name of SECRETS) {
      const value = env[secretName(name, id)]
      if (value !== undefined) own[name] = value
    }
    const label = typeof fields.label === 'string' && fields.label.trim() !== '' ? fields.label.trim() : id
    return { id, label, env: own, cwd: dirname(path) }
  })
}
