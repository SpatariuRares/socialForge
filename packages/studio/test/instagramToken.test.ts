import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composePublishing } from '../server/publishing/compose'
import { fakeS3, type FakeS3 } from './fakeS3'

const TOKEN = 'IGAAtest-private-token-0123456789'
const media = {
  id: '2001',
  timestamp: '2026-12-20T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/FREEHAND/',
  caption: 'The bitter lesson, drawn freehand.\n\n#ai',
}

let root: string
let s3: FakeS3
let asked: URL[]
let answer: () => Response
const instagramFetch = async (input: string) => {
  asked.push(new URL(input))
  return answer()
}

const env = (extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => ({
  STUDIO_CONTENT: join(root, 'content'),
  STUDIO_TIMEZONE: 'UTC',
  STUDIO_R2_ACCOUNT_ID: 'testaccount',
  STUDIO_R2_ACCESS_KEY_ID: 'test-access-key-id',
  STUDIO_R2_SECRET_ACCESS_KEY: 'test-secret-access-key',
  STUDIO_R2_PUBLIC_BUCKET: 'media',
  STUDIO_R2_PRIVATE_BUCKET: 'queue',
  STUDIO_R2_PUBLIC_URL: 'https://media.example.org',
  ...extra,
})

const calendarOf = async (settings: NodeJS.ProcessEnv) => {
  const { options } = await composePublishing(settings, root, '/api', { fetch: s3.fetch }, { fetch: instagramFetch })
  return options.loadCalendar!
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-instagram-token-'))
  const post = join(root, 'content/drafts/2026-12-20-freehand-bitter-lesson')
  await mkdir(post, { recursive: true })
  await writeFile(join(post, 'copy.json'), JSON.stringify({ name: 'Freehand', formats: ['carousel'], caption: 'The bitter lesson, drawn freehand.' }))
  s3 = fakeS3()
  asked = []
  answer = () => new Response(JSON.stringify({ data: [media] }))
})

afterEach(async () => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

const tokenJson = (token = TOKEN) =>
  JSON.stringify({ version: 1, token, refreshed_at: '2026-12-01T00:00:00Z', expires_at: '2027-01-30T00:00:00Z' })

describe('Instagram media with the token of the connected queue', () => {
  it.each([200, 503])('finds a new publication on the next automatic read after HTTP %i without changing the project', async (status) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const folder = join(root, 'content/drafts/2026-12-20-freehand-bitter-lesson')
    const original = await readFile(join(folder, 'copy.json'), 'utf8')
    s3.put('queue/token.json', tokenJson())
    answer = () => Response.json(status === 200 ? { data: [] } : { error: { message: 'Unavailable' } }, { status })
    const load = await calendarOf(env())
    const before = await load()
    expect(before.posts).toMatchObject([{ state: 'planned' }])
    expect(before.instagramRefreshMs).toBe(300_000)
    if (status === 503) expect(before.problems).toContainEqual(expect.objectContaining({ source: 'instagram' }))

    answer = () => Response.json({ data: [media] })
    vi.advanceTimersByTime(300_000)
    const after = await load()
    expect(after.posts).toMatchObject([{
      cf: 'drafts/2026-12-20-freehand-bitter-lesson',
      state: 'published',
      publishedElsewhere: true,
      published: { media: '2001', permalink: media.permalink },
    }])
    expect(await readdir(folder)).toEqual(['copy.json'])
    expect(await readFile(join(folder, 'copy.json'), 'utf8')).toBe(original)
    expect(s3.requests.every(({ method }) => method === 'GET' || method === 'HEAD')).toBe(true)
  })

  it('reads token.json of the private bucket, read-only, and shows the hand-published post as published elsewhere', async () => {
    s3.put('queue/token.json', tokenJson())
    const warn = vi.spyOn(console, 'warn')
    const log = vi.spyOn(console, 'log')

    const calendar = await (await calendarOf(env()))()

    const post = calendar.posts.find((entry) => entry.cf === 'drafts/2026-12-20-freehand-bitter-lesson')
    expect(post).toMatchObject({ state: 'published', publishedElsewhere: true, published: { permalink: 'https://www.instagram.com/p/FREEHAND/' } })
    expect(post?.draftSoon).toBeUndefined()
    expect(calendar.posts.some((entry) => entry.offPlan)).toBe(false)
    expect(asked[0].searchParams.get('access_token')).toBe(TOKEN)
    expect(s3.requests.filter((request) => request.key === 'token.json').map((request) => request.method)).toEqual(['GET'])
    expect(s3.requests.every((request) => request.method === 'GET' || request.method === 'HEAD')).toBe(true)
    expect(JSON.stringify(calendar)).not.toContain(TOKEN)
    expect(JSON.stringify([...warn.mock.calls, ...log.mock.calls])).not.toContain(TOKEN)
  })

  it('keeps the media briefly: a second calendar load asks Instagram nothing', async () => {
    s3.put('queue/token.json', tokenJson())
    const load = await calendarOf(env())

    await load()
    await load()

    expect(asked).toHaveLength(1)
  })

  it('serves the calendar with a problem of the Instagram source when Instagram fails, never the token', async () => {
    s3.put('queue/token.json', tokenJson())
    answer = () => new Response(JSON.stringify({ error: { message: `Invalid token ${TOKEN}` } }), { status: 400 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const calendar = await (await calendarOf(env()))()

    expect(calendar.posts.find((entry) => entry.cf.endsWith('freehand-bitter-lesson'))?.state).toBe('planned')
    expect(calendar.problems).toEqual([expect.objectContaining({ source: 'instagram', message: expect.stringContaining('Instagram API, HTTP 400') })])
    expect(JSON.stringify(calendar)).not.toContain(TOKEN)
    expect(JSON.stringify(warn.mock.calls)).not.toContain(TOKEN)
  })

  it('says so as a problem when the private bucket has no token.json yet', async () => {
    const calendar = await (await calendarOf(env()))()

    expect(asked).toHaveLength(0)
    expect(calendar.problems).toEqual([expect.objectContaining({ source: 'instagram', path: 'queue/token.json' })])
  })

  it('uses the environment token without a connected queue', async () => {
    const { STUDIO_R2_ACCOUNT_ID: _, ...noQueue } = env({ STUDIO_INSTAGRAM_TOKEN: 'env-token' })
    const settings = Object.fromEntries(Object.entries(noQueue).filter(([name]) => !name.startsWith('STUDIO_R2_')))

    const calendar = await (await calendarOf(settings))()

    expect(asked[0].searchParams.get('access_token')).toBe('env-token')
    expect(calendar.posts.find((entry) => entry.cf.endsWith('freehand-bitter-lesson'))?.publishedElsewhere).toBe(true)
  })
})
