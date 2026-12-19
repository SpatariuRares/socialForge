// A simulated Instagram Graph API (Instagram API with Instagram Login), for the
// publishing tests. It answers the calls the publisher makes, keeps its own
// profile, containers and quota, and never reaches Meta.
//
// The behaviour it imitates:
// https://developers.facebook.com/docs/instagram-platform/content-publishing/
// (carousel children: `image_url`, or `media_type=VIDEO` with `video_url`, and `is_carousel_item=true`)
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/content_publishing_limit/
// https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media

export type Status = 'IN_PROGRESS' | 'FINISHED' | 'ERROR' | 'EXPIRED' | 'PUBLISHED'

export interface ProfileMedia {
  id: string
  caption?: string
  media_product_type: 'FEED' | 'REELS' | 'STORY'
  /** Meta's form: 2027-01-14T09:20:00+0000 */
  timestamp: string
  permalink: string
}

interface Container {
  id: string
  params: Record<string, string>
  /** How many times its status has been read. */
  polls: number
  published: boolean
}

export interface Call {
  method: string
  path: string
  params: Record<string, string>
}

export interface InstagramOptions {
  /** Media already on the profile, newest first. */
  profile?: ProfileMedia[]
  /** Published posts in the last 24 hours, and the most allowed. */
  quota?: { usage: number; total: number }
  /** The status of a container at its `poll`-th status read (0 first). FINISHED by default. */
  status?: (
    container: { image_url?: string; video_url?: string; media_type?: string; is_carousel_item?: string },
    poll: number,
  ) => Status
  /** Fail a call: return Meta's error message, or null to answer it. */
  fail?: (call: Call) => string | null
  /** When a media is published, for its timestamp. */
  clock?: () => string
  /** Media per page of GET /me/media. */
  pageSize?: number
  /** Called before each answer, for tests that look at the bucket mid-round. */
  onCall?: (call: Call) => void
}

const PREFIX = '/v27.0'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const metaError = (message: string) => json(400, { error: { message, type: 'OAuthException', code: 100 } })

export function simulatedInstagram(options: InstagramOptions = {}) {
  const profile = [...(options.profile ?? [])]
  const quota = { ...(options.quota ?? { usage: 0, total: 50 }) }
  const containers = new Map<string, Container>()
  const calls: Call[] = []
  let next = 1

  const statusOf = (container: Container): Status => {
    if (container.published) return 'PUBLISHED'
    return options.status?.(container.params, container.polls) ?? 'FINISHED'
  }

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.origin !== 'https://graph.instagram.com') throw new TypeError(`no network to ${url.origin}`)
    const method = init?.method ?? 'GET'
    const params: Record<string, string> =
      method === 'GET'
        ? Object.fromEntries(url.searchParams)
        : Object.fromEntries(new URLSearchParams(String(init?.body ?? '')))
    delete params.access_token
    const path = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : url.pathname
    const call = { method, path, params }
    calls.push(call)
    options.onCall?.(call)
    const failure = options.fail?.(call)
    if (failure) return metaError(failure)

    if (method === 'GET' && path === '/me/media') {
      const size = options.pageSize ?? 25
      const start = Number(params.after ?? 0)
      const data = profile.slice(start, start + size)
      const more = start + size < profile.length
      const nextUrl = new URL(url)
      nextUrl.searchParams.set('after', String(start + size))
      return json(200, { data, ...(more ? { paging: { next: nextUrl.toString() } } : {}) })
    }
    if (method === 'GET' && path === '/me/content_publishing_limit')
      return json(200, { data: [{ quota_usage: quota.usage, config: { quota_total: quota.total, quota_duration: 86400 } }] })
    if (method === 'POST' && path === '/me/media') {
      if (params.media_type === 'CAROUSEL') {
        const children = (params.children ?? '').split(',').map((id) => containers.get(id))
        if (children.some((child) => child === undefined || statusOf(child) !== 'FINISHED'))
          return metaError('a carousel child is not ready')
      } else if (params.media_type === 'REELS' || params.media_type === 'VIDEO') {
        if (!params.video_url) return metaError('video_url is required')
        if (params.media_type === 'VIDEO' && params.is_carousel_item !== 'true') return metaError('VIDEO is for carousel items')
      } else if (!params.image_url) return metaError('image_url is required')
      // Meta downloads the file: an image container of a video fails.
      else if (/\.mp4$/i.test(params.image_url)) return metaError('Only photo or video can be accepted as media type.')
      const id = `c${next++}`
      containers.set(id, { id, params, polls: 0, published: false })
      return json(200, { id })
    }
    if (method === 'POST' && path === '/me/media_publish') {
      const container = containers.get(params.creation_id ?? '')
      if (container === undefined) return metaError('unknown container')
      if (container.published) return metaError('the container was already published')
      if (container.params.is_carousel_item === 'true') return metaError('a carousel item cannot be published alone')
      if (statusOf(container) !== 'FINISHED') return metaError('the media is not ready to be published')
      if (quota.usage >= quota.total) return metaError('the content publishing limit is reached')
      container.published = true
      quota.usage++
      const media: ProfileMedia = {
        id: `1780000000000${String(next++).padStart(4, '0')}`,
        caption: container.params.caption,
        media_product_type: container.params.media_type === 'REELS' ? 'REELS' : 'FEED',
        timestamp: options.clock?.() ?? '2027-01-14T10:00:05+0000',
        permalink: `https://www.instagram.com/p/SIM${next}/`,
      }
      profile.unshift(media)
      return json(200, { id: media.id })
    }
    if (method === 'GET') {
      const id = path.slice(1)
      const container = containers.get(id)
      if (container !== undefined) {
        const status_code = statusOf(container)
        container.polls++
        // `status` carries Meta's reason next to an ERROR.
        return json(200, { id, status_code, ...(status_code === 'ERROR' ? { status: 'Error: the video could not be processed' } : {}) })
      }
      const media = profile.find((entry) => entry.id === id)
      if (media !== undefined) return json(200, { id, permalink: media.permalink })
    }
    return metaError(`the simulator does not know ${method} ${path}`)
  }

  return {
    fetch,
    calls,
    profile,
    quota,
    /** The containers created, in order, with their parameters. */
    created: () => calls.filter((call) => call.method === 'POST' && call.path === '/me/media').map((call) => call.params),
    published: () => calls.filter((call) => call.method === 'POST' && call.path === '/me/media_publish'),
  }
}
