import { resolve, sep } from 'node:path'
import { FORMATS } from '../../shared/calendar'
import { isFormat } from './checks'
import { wholeNumberFromEnv } from '../env'
import type { PostState, ProjectConfig } from './project'
import type { SameThemeConfig } from './signals/sameTheme'
import type { QueueConfig } from './sources/queue'
import { isDatedFolderState, type DatedFolder } from './sources/datedFolders'
import { DEFAULT_SCHEDULE, isReadingSchedule, type ReadingSchedule } from '../../../../contracts/analytics/follow'

const STATE_VARIABLES: Record<PostState, string> = {
  drafts: 'STUDIO_STATE_DRAFTS',
  approved: 'STUDIO_STATE_APPROVED',
  published: 'STUDIO_STATE_PUBLISHED',
}

/**
 * The project Studio reads, from environment variables:
 *
 * - `STUDIO_CONTENT`: the project's content folder (required to show posts),
 *   absolute or relative to the working directory;
 * - `STUDIO_STATE_DRAFTS`, `STUDIO_STATE_APPROVED`, `STUDIO_STATE_PUBLISHED`:
 *   the state folder names, when the project renames them.
 *
 * Returns undefined when no project is configured.
 */
export function projectConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): ProjectConfig | undefined {
  const content = env.STUDIO_CONTENT?.trim()
  if (!content) return undefined

  const states: ProjectConfig['states'] = {}
  for (const [state, variable] of Object.entries(STATE_VARIABLES) as [PostState, string][]) {
    const folder = env[variable]?.trim()
    if (folder) states[state] = folder
  }
  return { contentDir: resolve(cwd, content), states }
}

/**
 * The publishing queue Studio reads, from `STUDIO_QUEUE`: the folder holding
 * the queue's `manifest.json` and `published.json` (one account), absolute or
 * relative to the working directory. Returns undefined when it is not set.
 */
export function queueConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): QueueConfig | undefined {
  const dir = env.STUDIO_QUEUE?.trim()
  return dir ? { dir: resolve(cwd, dir) } : undefined
}

/**
 * A project's own scheduled folders (`YYYY-MM-DD-<id>` subfolders), from
 * `STUDIO_DATED_FOLDERS`: a comma-separated list of `<format>=<folder>`,
 * each folder absolute or relative to the working directory. An entry
 * `<format>:<state>=<folder>` declares the state of its posts, `planned`
 * (the default) or `published`. Each folder is labelled by its own name
 * (see `shortLabel`).
 */
export function datedFoldersFromEnv(env: NodeJS.ProcessEnv, cwd: string): DatedFolder[] {
  const value = env.STUDIO_DATED_FOLDERS?.trim()
  if (!value) return []

  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '')
    .map((entry) => {
      const separator = entry.indexOf('=')
      const [kind, state] = entry.slice(0, separator).split(':').map((part) => part.trim())
      const label = entry.slice(separator + 1).trim()
      if (separator < 0 || !isFormat(kind) || label === '') {
        throw new Error(
          `STUDIO_DATED_FOLDERS: "${entry}" must be <format>=<folder>, with format one of ${FORMATS.join(', ')}`,
        )
      }
      if (state === undefined) return { dir: resolve(cwd, label), kind }
      if (!isDatedFolderState(state)) {
        throw new Error(`STUDIO_DATED_FOLDERS: "${entry}" has an unknown state "${state}": use planned or published`)
      }
      return { dir: resolve(cwd, label), kind, state }
    })
    .map((folder, _, all) => ({ label: shortLabel(folder.dir, all.map((other) => other.dir)), ...folder }))
}

/**
 * How a scheduled folder is named in the calendar data (`cf`, problems): its
 * own name, with as many parent folders as needed to tell it apart from the
 * other configured folders. Never its absolute path, which would show the
 * home folder.
 */
function shortLabel(dir: string, dirs: string[]): string {
  const segments = dir.split(sep).filter((segment) => segment !== '')
  const suffix = (path: string, length: number) => path.split(sep).filter((segment) => segment !== '').slice(-length).join('/')
  let length = 1
  while (length < segments.length && dirs.some((other) => other !== dir && suffix(other, length) === suffix(dir, length))) length++
  return suffix(dir, length)
}

/**
 * The Instagram source, from environment variables:
 *
 * - `STUDIO_INSTAGRAM_TOKEN`: an Instagram User access token (Instagram API
 *   with Instagram Login); without it the source is skipped;
 * - `STUDIO_TIMEZONE`: the IANA time zone that gives a media its day,
 *   defaulting to the system's.
 */
export function instagramConfigFromEnv(env: NodeJS.ProcessEnv): { token: string; timeZone?: string } | undefined {
  const token = env.STUDIO_INSTAGRAM_TOKEN?.trim()
  if (!token) return undefined
  const timeZone = env.STUDIO_TIMEZONE?.trim()
  return timeZone ? { token, timeZone } : { token }
}

/**
 * The same-theme signal, from environment variables:
 *
 * - `STUDIO_IDEAS`: the ideas source that gives posts their themes, a
 *   Markdown file or a folder of notes, absolute or relative to the working
 *   directory;
 * - `STUDIO_IDEAS_IGNORE`: comma-separated themes to leave out;
 * - `STUDIO_SAME_THEME_DAYS`: posts sharing a theme fewer than this many days
 *   apart are flagged (default 3).
 *
 * Returns undefined when no ideas file is configured.
 */
export function sameThemeConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): SameThemeConfig | undefined {
  const ideas = env.STUDIO_IDEAS?.trim()
  if (!ideas) return undefined

  const config: SameThemeConfig = { ideasFile: resolve(cwd, ideas), days: wholeNumberFromEnv(env, 'STUDIO_SAME_THEME_DAYS', 3, 1) }
  const ignore = (env.STUDIO_IDEAS_IGNORE ?? '')
    .split(',')
    .map((theme) => theme.trim())
    .filter((theme) => theme !== '')
  return ignore.length > 0 ? { ...config, ignore } : config
}

/**
 * `STUDIO_READING_SCHEDULE`: when the Insights collector reads the followed
 * posts, `2-7-28` (the default) or `1-3-7` (24 hours, 72 hours and 7 days).
 * Throws on another value.
 */
export function readingScheduleFromEnv(env: NodeJS.ProcessEnv): ReadingSchedule {
  const value = env.STUDIO_READING_SCHEDULE?.trim()
  if (!value) return DEFAULT_SCHEDULE
  if (!isReadingSchedule(value)) throw new Error(`STUDIO_READING_SCHEDULE: "${value}" is neither 2-7-28 nor 1-3-7`)
  return value
}
