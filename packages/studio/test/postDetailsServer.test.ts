import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import type { CalendarPost } from '../shared/calendar'
import { createStudioServer } from '../server/app'
import { previewFinder, withPostDetails, type PostDetailsOptions } from '../server/details'

let scratch: string
let server: Server | undefined

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-details-'))
})

afterEach(async () => {
  if (server) await new Promise<void>((resolve) => server!.close(() => resolve()))
  server = undefined
  await rm(scratch, { recursive: true, force: true })
})

async function file(path: string, body: string | Buffer) {
  await mkdir(join(scratch, path, '..'), { recursive: true })
  await writeFile(join(scratch, path), body)
}

const post = (cf: string, kind: CalendarPost['kind'] = 'carousel'): CalendarPost => ({
  id: `${cf}#${kind}`,
  cf,
  name: cf.slice(cf.lastIndexOf('/') + 1),
  kind,
  date: '2026-12-21',
  state: 'planned',
  dateSource: 'folder',
})

const options = (): PostDetailsOptions => ({
  contentDir: join(scratch, 'content'),
  rendersDir: join(scratch, 'renders'),
  datedFolders: [{ label: 'scheduled', dir: join(scratch, 'out/scheduled') }],
})

const enrich = (posts: CalendarPost[]) => withPostDetails(async () => ({ posts }), options())()

describe('post details', () => {
  it('names a scheduled post by the title of its copy.json, with its hook and the first line of its caption', async () => {
    await file(
      'content/approved/fern-care/copy.json',
      JSON.stringify({ title: 'Caring for ferns', name: 'Ferns', hook: 'Your fern is thirsty', caption: '\nWater twice a week.\nMore below.' }),
    )

    const [details] = (await enrich([post('scheduled/2026-12-21-fern-care')])).posts

    expect(details).toMatchObject({ name: 'Caring for ferns', hook: 'Your fern is thirsty', caption: 'Water twice a week.' })
  })

  it('falls back to the name of copy.json, and to caption.txt of the post folder', async () => {
    await file('content/drafts/2026-12-21-moss/copy.json', JSON.stringify({ name: 'Moss walls' }))
    await file('out/scheduled/2026-12-21-moss/caption.txt', 'Moss grows anywhere.\nSecond line.')

    const [project, scheduled] = (await enrich([post('drafts/2026-12-21-moss'), post('scheduled/2026-12-21-moss', 'reel')])).posts

    expect(project).toMatchObject({ name: 'Moss walls' })
    expect(project.caption).toBeUndefined()
    expect(scheduled).toMatchObject({ name: 'Moss walls', caption: 'Moss grows anywhere.' })
  })

  it('keeps the name of a post without copy.json', async () => {
    const [details] = (await enrich([post('scheduled/2026-12-21-lonely')])).posts

    expect(details.name).toBe('2026-12-21-lonely')
    expect(details).not.toHaveProperty('hook')
    expect(details).not.toHaveProperty('preview')
  })

  it('links the preview image of the renders folder when one exists', async () => {
    await file('renders/fern-care/post-1.jpg', 'jpeg')

    const [withPreview, without] = (await enrich([post('scheduled/2026-12-21-fern-care'), post('drafts/other')])).posts

    expect(withPreview.preview).toBe(`/api/preview?id=${encodeURIComponent('scheduled/2026-12-21-fern-care#carousel')}`)
    expect(without).not.toHaveProperty('preview')
  })
})

describe('GET /api/preview', () => {
  async function start() {
    server = createStudioServer({ staticDir: scratch, loadPreview: previewFinder(options()) })
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${(server!.address() as AddressInfo).port}`
    return (id: string) => fetch(`${base}/api/preview?id=${encodeURIComponent(id)}`)
  }

  it('serves the preview image of a post', async () => {
    await file('renders/fern-care/image.jpg', 'jpeg-bytes')
    const preview = await start()

    const response = await preview('scheduled/2026-12-21-fern-care#image')

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/jpeg')
    expect(await response.text()).toBe('jpeg-bytes')
  })

  it('serves the preview of an undated post by its id alone', async () => {
    await file('renders/idea/post-1.jpg', 'cover')
    const preview = await start()

    expect(await (await preview('idea')).text()).toBe('cover')
  })

  it('answers 404 for a post without a preview, a missing id or a path that leaves the configured folders', async () => {
    await file('secret/post-1.jpg', 'secret')
    await file('content/drafts/x/copy.json', '{}')
    await symlink(join(scratch, 'secret'), join(scratch, 'renders-link'))
    await mkdir(join(scratch, 'renders'), { recursive: true })
    await symlink(join(scratch, 'secret'), join(scratch, 'renders/leak'))
    const preview = await start()

    for (const id of ['drafts/x#reel', '', '..', '../secret', '../../secret/post-1.jpg', 'leak', 'renders-link']) {
      const response = await preview(id)
      expect(response.status, id).toBe(404)
      expect(await response.text()).not.toContain('secret')
    }
  })
})
