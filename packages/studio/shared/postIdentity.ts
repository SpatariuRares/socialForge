/**
 * Who a post is: its calendar id, the content id of its folder, the dated and
 * undated folder names, whether two folders are the same post, and how the
 * open post is found again after a reload. Nothing else builds or splits a
 * calendar id.
 */
import { FORMATS, type CalendarPost, type Format } from './calendar'

/** Whether `YYYY-MM-DD` names a day that exists (no 2026-02-30). */
export function isRealDay(date: string): boolean {
  const [year, month, day] = date.split('-').map(Number)
  const parsed = new Date(Date.UTC(year, month - 1, day))
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day
}

/** A folder name that starts with a `YYYY-MM-DD` date, alone or followed by `-<id>`. */
const DATE_PREFIX = /^(\d{4}-\d{2}-\d{2})(?:-(.+))?$/

export type DatePrefix =
  /** `YYYY-MM-DD-<id>` (or `YYYY-MM-DD`) with a real day; `id` is undefined without one. */
  | { status: 'dated'; date: string; id?: string }
  /** The name does not start with a `YYYY-MM-DD` date: the post has no date. */
  | { status: 'undated'; reason: string }
  /** The name starts with a `YYYY-MM-DD` date that is not a real day: reported, never guessed. */
  | { status: 'malformed'; reason: string }

/**
 * Read the `YYYY-MM-DD` prefix of a post folder name, the project convention
 * of the contract's layout.json.
 */
export function readDatePrefix(name: string): DatePrefix {
  const match = DATE_PREFIX.exec(name)
  if (!match) return { status: 'undated', reason: 'name does not start with a YYYY-MM-DD- date prefix' }
  const [, date, id] = match
  if (!isRealDay(date)) return { status: 'malformed', reason: `${date} is not a valid date` }
  return id === undefined ? { status: 'dated', date } : { status: 'dated', date, id }
}

/** The post folder of a `cf`: its last segment (`drafts/seed-round` gives `seed-round`). */
export function postFolder(cf: string): string {
  return cf.slice(cf.lastIndexOf('/') + 1)
}

/** The `<id>` of a dated folder name `YYYY-MM-DD-<id>`; undefined for any other name. */
export function undatedId(folder: string): string | undefined {
  const prefix = readDatePrefix(folder)
  return prefix.status === 'dated' ? prefix.id : undefined
}

/** The content id of a `cf` (or of a folder name): its post folder without the `YYYY-MM-DD-` date. */
export function contentId(cf: string): string {
  const folder = postFolder(cf)
  return undatedId(folder) ?? folder
}

/** The post folder of a `cf` and its content id, once each: the names a renders folder may file it under. */
export function folderNames(cf: string): string[] {
  return [...new Set([postFolder(cf), contentId(cf)])]
}

/** The folder name of content `id` planned on `date`: `YYYY-MM-DD-<id>`. */
export function datedFolderName(date: string, id: string): string {
  return `${date}-${id}`
}

/** Whether a delivery folder `name` holds content `id`: `<id>`, `senza-data-<id>` or `YYYY-MM-DD-<id>`. */
export function isFolderOf(name: string, id: string): boolean {
  return name === id || name === 'senza-data-' + id || undatedId(name) === id
}

/**
 * Whether two post folders, as two sources name them, are the same post: the
 * last segment of `cf` (the post folder) is the same, or one is a dated
 * scheduled folder `YYYY-MM-DD-<id>` and the other is `<id>`. Two dated
 * folders with the same `<id>` and different dates are different posts. An
 * empty `cf` (a queue item without a folder) matches nothing.
 */
export function samePost(a: string, b: string): boolean {
  const folderA = postFolder(a)
  const folderB = postFolder(b)
  if (folderA === '' || folderB === '') return false
  return folderA === folderB || undatedId(folderA) === folderB || undatedId(folderB) === folderA
}

const QUEUE = 'queue#'

/** The calendar id of a post folder in one format: `<cf>#<kind>`. */
export function calendarId(cf: string, kind: Format): string {
  return `${cf}#${kind}`
}

/** The calendar id of a queue item: `queue#<item id>`. */
export function queueCalendarId(itemId: string): string {
  return QUEUE + itemId
}

export type ParsedCalendarId = { source: 'folder'; cf: string; kind: Format } | { source: 'queue'; itemId: string }

/** What a calendar id names; undefined for anything `calendarId` or `queueCalendarId` did not build. */
export function parseCalendarId(id: string): ParsedCalendarId | undefined {
  if (id.startsWith(QUEUE)) return { source: 'queue', itemId: id.slice(QUEUE.length) }
  const hash = id.lastIndexOf('#')
  if (hash <= 0) return undefined
  const kind = id.slice(hash + 1)
  if (!(FORMATS as readonly string[]).includes(kind)) return undefined
  return { source: 'folder', cf: id.slice(0, hash), kind: kind as Format }
}

/** A post as identity sees it. */
export type PostRef = Pick<CalendarPost, 'id' | 'cf' | 'kind' | 'alsoIn'>

const listed = (post: Pick<PostRef, 'alsoIn'>) => (post.alsoIn ?? []).map((entry) => entry.cf).filter((cf) => cf !== '')

/**
 * The post `previous` is after a reload: the post with its id, else the post
 * of its format that lists it as another source of the same content, or that
 * it listed (the queue item of a scheduled post takes the post's place, and
 * the other way round). `previous` may be a calendar id. Undefined when the
 * post is gone.
 */
export function follow<T extends PostRef>(previous: PostRef | string, posts: readonly T[]): T | undefined {
  const ref: Omit<PostRef, 'kind'> & { kind?: Format } = typeof previous === 'string' ? refOf(previous) : previous
  const exact = posts.find((post) => post.id === ref.id)
  if (exact || ref.kind === undefined) return exact
  const own = [ref.cf].filter((cf) => cf !== '')
  const theirs = listed(ref)
  return posts.find((post) => {
    if (post.kind !== ref.kind) return false
    const sources = [post.cf, ...listed(post)].filter((cf) => cf !== '')
    return listed(post).some((cf) => own.includes(cf) || theirs.includes(cf)) || sources.some((cf) => theirs.includes(cf))
  })
}

function refOf(id: string): Omit<PostRef, 'kind'> & { kind?: Format } {
  const parsed = parseCalendarId(id)
  return parsed?.source === 'folder' ? { id, cf: parsed.cf, kind: parsed.kind } : { id, cf: '' }
}

/**
 * A key for what the browser keeps about a post (its draft publishing
 * options): the same while the post moves to another day or becomes a queue
 * item, since it names the content and the format, not the folder. A queue
 * item without a folder is keyed by its id.
 */
export function browserKey(post: Pick<PostRef, 'id' | 'cf' | 'kind'>): string {
  return post.cf === '' ? post.id : `${contentId(post.cf)}#${post.kind}`
}
