import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createStudioServer } from '../server/app'
import { withReadiness } from '../server/publishing/attention'
import { readProjectCalendar } from '../server/publishing/project'
import { createPostRecorder } from '../server/publishing/recordPost'
import { withInstagram } from '../server/publishing/sources/instagram'
import { readCaption } from '../server/publishing/details'
import { calendarId } from '../shared/postIdentity'

let root: string
let contentDir: string
let server: Server
let baseUrl: string

const cf = 'drafts/2026-12-20-freehand-bitter-lesson'
const postId = calendarId(cf, 'carousel')
const manualCf = 'approved/2026-12-21-harbour-lights'
const media = {
  id: '2001',
  timestamp: '2026-12-20T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/FREEHAND/',
  caption: 'The bitter lesson, drawn freehand.',
}

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

function post(path: string, body: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const req = request(`${baseUrl}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
      let text = ''
      res.on('data', (chunk) => (text += chunk))
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: JSON.parse(text || '{}') }))
    })
    req.on('error', reject)
    req.end(JSON.stringify(body))
  })
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-record-post-'))
  contentDir = join(root, 'content')
  await write(join(contentDir, cf, 'copy.json'), JSON.stringify({ formats: ['carousel'], caption: 'The bitter lesson, drawn freehand.' }))
  await write(join(contentDir, manualCf, 'copy.json'), JSON.stringify({ formats: ['reel'] }))
  const project = { contentDir }
  const fetch = async () => new Response(JSON.stringify({ data: [media] }))
  const loadCalendar = withReadiness(
    withInstagram(() => readProjectCalendar(project), { token: 'secret', fetch, timeZone: 'UTC', captionOf: (p) => readCaption(p, { contentDir }) }),
    project,
  )
  const recorder = createPostRecorder({ loadCalendar, files: { contentDir }, account: 'example.page' })
  server = createStudioServer({ staticDir: root, loadCalendar, recorder })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(root, { recursive: true, force: true })
})

const publication = { url: 'https://www.instagram.com/p/FREEHAND/', date: '2026-12-20', account: 'example.page', formats: ['carousel'] }

describe('record a post published elsewhere', () => {
  it('previews the record of a detected post without changing anything, then records it on confirm', async () => {
    const preview = await post('/api/publication/post/preview', { post: postId })

    expect(preview).toEqual({
      status: 200,
      body: {
        status: 'planned',
        publication,
        changes: [`Write ${cf}/publication.json`, `Move ${cf} to published/2026-12-20-freehand-bitter-lesson`],
        verified: true,
      },
    })
    await expect(readFile(join(contentDir, cf, 'copy.json'), 'utf8')).resolves.toContain('freehand')

    const recorded = await post('/api/publication/post/record', { post: postId })

    expect(recorded.body.status).toBe('recorded')
    const written = await readFile(join(contentDir, 'published/2026-12-20-freehand-bitter-lesson/publication.json'), 'utf8')
    expect(JSON.parse(written)).toEqual(publication)
  })

  it('marks a post as published by hand with the permalink the owner pastes', async () => {
    const recorded = await post('/api/publication/post/record', {
      post: calendarId(manualCf, 'reel'),
      permalink: 'https://www.instagram.com/reel/HARBOUR/?igsh=abc',
      at: '2026-12-19T10:00',
    })

    expect(recorded.status).toBe(200)
    const written = await readFile(join(contentDir, 'published/2026-12-21-harbour-lights/publication.json'), 'utf8')
    expect(JSON.parse(written)).toEqual({ url: 'https://www.instagram.com/reel/HARBOUR/', date: '2026-12-19', account: 'example.page', formats: ['reel'] })
  })

  it('refuses a post with no permalink detected or pasted, and a permalink that is not Instagram', async () => {
    const none = await post('/api/publication/post/preview', { post: calendarId(manualCf, 'reel') })
    const wrong = await post('/api/publication/post/preview', { post: calendarId(manualCf, 'reel'), permalink: 'https://example.org/p/X/' })

    expect(none).toEqual({ status: 422, body: { status: 'refused', problems: ['Paste the Instagram permalink of the post.'] } })
    expect(wrong).toEqual({ status: 422, body: { status: 'refused', problems: ['https://example.org/p/X/ is not an Instagram post permalink.'] } })
  })

  it('refuses a post that is not on the calendar', async () => {
    const unknown = await post('/api/publication/post/preview', { post: 'drafts/nothing#reel' })

    expect(unknown).toEqual({ status: 422, body: { status: 'refused', problems: ['No post drafts/nothing#reel on the calendar.'] } })
  })
})
