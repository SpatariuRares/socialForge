/**
 * The profiles set up inside Studio, kept in `profiles.json` in the app data
 * folder (`appData.ts`). The file holds handles, time zones, folders and
 * bucket names; keys never go in it, they stay in the OS credential store.
 *
 * A stored profile becomes the same `STUDIO_*` settings an environment setup
 * gives (`settingsOf`), so Publishing reads both the same way.
 */
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { delimiter, dirname, isAbsolute, resolve } from 'node:path'
import { isTimeZone } from '../../shared/timeZone'
import { publicUrlProblem, DEFAULT_PUBLISH_TIMES, DEFAULT_SCHEDULE, FOLDER_ROLES, IDEA_LAKE_PATHS, isReadingSchedule, READING_SCHEDULE_OPTIONS, type FolderRole, type ReadingSchedule, type IdeaLakePaths, type ProfileInput, type ProfileQueue, type StoredProfile } from '../../shared/setup'
import { isFolder } from './detect'

const VERSION = 1
const HANDLE = /^[A-Za-z0-9._]{1,30}$/
const ACCOUNT_ID = /^[0-9a-f]{32}$/i
const BUCKET = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/
const ID_LENGTH = 32
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const labelOf = (role: FolderRole) => FOLDER_ROLES.find((info) => info.role === role)!.label

/** The queue of the form, or undefined when none was given; throws on a queue given in part or wrong. */
function validateQueue(queue: unknown): ProfileQueue | undefined {
  if (queue === undefined || queue === null) return undefined
  const fields = queue as Record<string, unknown>
  const given: ProfileQueue = {
    accountId: text(fields.accountId),
    privateBucket: text(fields.privateBucket),
    publicBucket: text(fields.publicBucket),
    publicUrl: text(fields.publicUrl).replace(/\/+$/, ''),
  }
  if (!ACCOUNT_ID.test(given.accountId)) throw new Error('The Cloudflare account ID is 32 hexadecimal characters')
  if (!BUCKET.test(given.privateBucket)) throw new Error('Name the queue bucket: lowercase letters, digits and -')
  if (!BUCKET.test(given.publicBucket)) throw new Error('Name the media bucket: lowercase letters, digits and -')
  if (given.privateBucket === given.publicBucket) throw new Error('The queue bucket and the media bucket must be two different buckets')
  let url: URL | undefined
  try {
    url = new URL(given.publicUrl)
  } catch {
    url = undefined
  }
  if (url?.protocol !== 'https:') throw new Error('The public media address must start with https://')
  const problem = publicUrlProblem(given.publicUrl)
  if (problem) throw new Error(problem)
  return given
}

/** The publish times of the form: sorted, once each, the defaults when none were sent; throws on a time that is not `HH:MM`. */
function validateTimes(value: unknown): string[] {
  if (value === undefined || value === null) return [...DEFAULT_PUBLISH_TIMES]
  const given = (Array.isArray(value) ? value : String(value).split(',')).map(text).filter((time) => time !== '')
  if (given.length === 0) throw new Error('Publish times: give at least one time HH:MM')
  for (const time of given) if (!TIME.test(time)) throw new Error(`Publish times: "${time}" is not a time HH:MM`)
  return [...new Set(given)].sort()
}

/** The reading schedule of the form, the default when none was sent; throws on one it does not know. */
function validateSchedule(value: unknown): ReadingSchedule {
  if (value === undefined || value === null || value === '') return DEFAULT_SCHEDULE
  if (!isReadingSchedule(value)) throw new Error(`Reading schedule: choose ${READING_SCHEDULE_OPTIONS.map((option) => option.label).join(', or ')}`)
  return value
}

const isFile = async (path: string) => (await stat(path).catch(() => undefined))?.isFile() === true

/** The Idea Lake paths of the form, the ones given; throws on one that is not absolute or not there. */
async function validateIdeaLake(value: unknown): Promise<IdeaLakePaths> {
  const given = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const paths: IdeaLakePaths = {}
  for (const { key, label, kind } of IDEA_LAKE_PATHS) {
    const path = text(given[key])
    if (!path) continue
    if (!isAbsolute(path)) throw new Error(`${label}: choose an absolute path`)
    if (!(kind === 'folder' ? await isFolder(path) : await isFile(path))) throw new Error(`${label} ${kind} not found: ${path}`)
    paths[key] = resolve(path)
  }
  return paths
}

/** A profile the form sent, checked and cleaned; throws with a message naming the field. */
export async function validateProfile(input: unknown): Promise<ProfileInput> {
  const fields = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const handle = text(fields.handle).replace(/^@/, '')
  if (!HANDLE.test(handle)) throw new Error('The Instagram handle has letters, digits, . and _ only, up to 30')
  const timeZone = text(fields.timeZone)
  if (!isTimeZone(timeZone)) throw new Error(`"${timeZone}" is not a time zone`)
  const project = text(fields.project)
  if (!isAbsolute(project)) throw new Error('Choose the project folder')
  if (!(await isFolder(project))) throw new Error(`Project folder not found: ${project}`)

  const given = (typeof fields.folders === 'object' && fields.folders !== null ? fields.folders : {}) as Record<string, unknown>
  const folders: ProfileInput['folders'] = {}
  for (const { role, label } of FOLDER_ROLES) {
    const path = text(given[role])
    if (!path) continue
    if (!isAbsolute(path)) throw new Error(`${label}: choose an absolute folder`)
    // The settings list folders separated by commas.
    if (path.includes(',')) throw new Error(`${label}: Studio cannot read a folder with a comma in its path`)
    if (!(await isFolder(path))) throw new Error(`${label} folder not found: ${path}`)
    folders[role] = resolve(path)
  }
  if (!folders.content) throw new Error(`Choose the ${labelOf('content')} folder: Studio reads the posts from it`)

  const queue = validateQueue(fields.queue)
  const publishTimes = validateTimes(fields.publishTimes)
  const ideaLake = await validateIdeaLake(fields.ideaLake)
  const readingSchedule = validateSchedule(fields.readingSchedule)
  return { handle, timeZone, project: resolve(project), folders, ...(queue && { queue }), publishTimes, ...(Object.keys(ideaLake).length > 0 && { ideaLake }), readingSchedule }
}

/** The id of a new profile: its handle as lowercase letters, digits and -, not taken by `taken`. */
export function profileId(handle: string, taken: string[]): string {
  const name = handle.toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
  // An id starts with a letter or a digit: `_x` becomes `p-x`.
  const trimmed = name.replace(/^[^a-z0-9]+/, '')
  const base = (trimmed === name ? name : `p-${trimmed}`).slice(0, ID_LENGTH - 3) || 'profile'
  let id = base
  for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`
  return id
}

/** The `STUDIO_*` settings of a stored profile, the way an environment setup writes them. */
export function settingsOf(profile: ProfileInput): NodeJS.ProcessEnv {
  const { folders } = profile
  const list = (entries: [string, string | undefined][]) =>
    entries.filter((entry): entry is [string, string] => entry[1] !== undefined).map(([name, dir]) => `${name}=${dir}`).join(',')
  const dated = list([
    ['reel', folders.reelScheduled],
    ['carousel', folders.carouselScheduled],
    ['reel:published', folders.reelPublished],
    ['carousel:published', folders.carouselPublished],
  ])
  const drafts = list([
    ['reel', folders.reelDrafts],
    ['carousel', folders.carouselDrafts],
  ])
  const mediaRoots = [folders.reelDrafts, folders.carouselDrafts].filter((dir) => dir !== undefined)
  const env: NodeJS.ProcessEnv = { STUDIO_INSTAGRAM_ACCOUNT: profile.handle, STUDIO_TIMEZONE: profile.timeZone, STUDIO_CONTENT: folders.content }
  if (folders.renders) env.STUDIO_RENDERS = folders.renders
  if (dated) env.STUDIO_DATED_FOLDERS = dated
  if (drafts) env.STUDIO_DRAFT_FOLDERS = drafts
  if (mediaRoots.length > 0) env.STUDIO_MEDIA_ROOTS = mediaRoots.join(delimiter)
  if (profile.queue) {
    env.STUDIO_R2_ACCOUNT_ID = profile.queue.accountId
    env.STUDIO_R2_PRIVATE_BUCKET = profile.queue.privateBucket
    env.STUDIO_R2_PUBLIC_BUCKET = profile.queue.publicBucket
    env.STUDIO_R2_PUBLIC_URL = profile.queue.publicUrl
  }
  env.STUDIO_SCHEDULE_TIMES = (profile.publishTimes ?? DEFAULT_PUBLISH_TIMES).join(',')
  env.STUDIO_READING_SCHEDULE = profile.readingSchedule ?? DEFAULT_SCHEDULE
  // The ideas folder is STUDIO_IDEAS too: it gives the posts their themes.
  for (const { key, variable } of IDEA_LAKE_PATHS) {
    const path = profile.ideaLake?.[key]
    if (path) env[variable] = path
  }
  return env
}

/** The profiles kept in `file`, none when it does not exist yet. Throws on a file it cannot read. */
export async function readProfileFile(file: string): Promise<StoredProfile[]> {
  let data: string
  try {
    data = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw new Error(`Cannot read the profiles file ${file}`)
  }
  let parsed: { version?: unknown; profiles?: unknown }
  try {
    parsed = JSON.parse(data)
  } catch {
    throw new Error(`The profiles file ${file} is not valid JSON: fix it or move it away`)
  }
  if (parsed?.version !== VERSION || !Array.isArray(parsed.profiles)) throw new Error(`The profiles file ${file} is not a Studio profiles file (version ${VERSION})`)
  // A profile saved before publish times or reading schedules existed gets the defaults.
  return (parsed.profiles as StoredProfile[]).map((profile) => ({
    ...profile,
    publishTimes: profile.publishTimes ?? [...DEFAULT_PUBLISH_TIMES],
    readingSchedule: profile.readingSchedule ?? DEFAULT_SCHEDULE,
  }))
}

/** Replace the profiles kept in `file`, written whole to a temporary file first so a crash never leaves half a file. */
export async function writeProfileFile(file: string, profiles: StoredProfile[]): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify({ version: VERSION, profiles }, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, file)
}
