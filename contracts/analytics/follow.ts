// The follow list, `analytics/follow.json` in a profile's private bucket:
// the published media whose Insights the collector reads. Studio writes it
// from the resolved entries of each post's insights.json; the collector only
// reads it. Plain TypeScript, no imports outside this folder.

export const FOLLOW_KEY = 'analytics/follow.json'
export const FOLLOW_VERSION = 1
/** The formats the follow list can name: the insights.json kinds of a carousel and a reel. */
export const FOLLOW_FORMATS = ['carousel', 'reel'] as const
export type FollowFormat = (typeof FOLLOW_FORMATS)[number]

export interface FollowedPost {
  /** The post folder, relative to the content folder, as Studio names it. */
  post: string
  format: FollowFormat
  /** The Instagram media id: digits only, so it is safe in a bucket key and a request path. */
  id: string
  /** The media's actual publication time: ISO 8601 with its offset. */
  published: string
}

export type FollowRead =
  | { ok: true; posts: FollowedPost[]; skipped: { index: number; reason: string }[] }
  | { ok: false; reason: string }

const MEDIA_ID = /^[0-9]+$/
const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/** True for an ISO 8601 moment with its offset (`Z` or `+01:00`) that is a real date. */
export const isMoment = (value: unknown): value is string =>
  typeof value === 'string' && ISO_WITH_OFFSET.test(value) && !Number.isNaN(Date.parse(value))

export const isMediaId = (value: unknown): value is string => typeof value === 'string' && MEDIA_ID.test(value)

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Why an entry of the follow list cannot be followed, or undefined when it can. */
export function followProblem(entry: unknown): string | undefined {
  if (!isObject(entry)) return 'not an object'
  if (typeof entry.post !== 'string' || entry.post === '') return 'no `post`'
  if (!FOLLOW_FORMATS.includes(entry.format as FollowFormat)) return '`format` is neither carousel nor reel'
  if (!isMediaId(entry.id)) return '`id` is not a media id'
  if (!isMoment(entry.published)) return '`published` is not an ISO 8601 moment with its offset'
  return undefined
}

/** The follow list in `text`. An unknown version or a body that is not a list is refused; a bad entry is skipped. */
export function readFollow(text: string): FollowRead {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { ok: false, reason: 'not valid JSON' }
  }
  if (!isObject(body)) return { ok: false, reason: 'not an object' }
  if (body.version !== FOLLOW_VERSION) return { ok: false, reason: `unknown version ${JSON.stringify(body.version)}` }
  if (!Array.isArray(body.posts)) return { ok: false, reason: '`posts` is not a list' }
  const posts: FollowedPost[] = []
  const skipped: { index: number; reason: string }[] = []
  for (const [index, entry] of body.posts.entries()) {
    const reason = followProblem(entry)
    if (reason !== undefined) skipped.push({ index, reason })
    else {
      const { post, format, id, published } = entry as FollowedPost
      posts.push({ post, format, id, published })
    }
  }
  return { ok: true, posts, skipped }
}

/** The text of a follow list holding `posts`, in a stable order (post, then format), so an unchanged list writes the same bytes. */
export function followText(posts: FollowedPost[]): string {
  const sorted = [...posts]
    .map(({ post, format, id, published }) => ({ post, format, id, published }))
    .sort((a, b) => (a.post === b.post ? a.format.localeCompare(b.format) : a.post < b.post ? -1 : 1))
  return `${JSON.stringify({ version: FOLLOW_VERSION, posts: sorted }, null, 2)}\n`
}
