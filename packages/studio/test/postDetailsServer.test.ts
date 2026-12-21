import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CalendarPost } from '../shared/calendar'
import { withPostDetails, type PostDetailsOptions } from '../server/publishing/details'
import { calendarId } from '../shared/postIdentity'

let scratch: string

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-details-'))
})

afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

async function file(path: string, body: string | Buffer) {
  await mkdir(join(scratch, path, '..'), { recursive: true })
  await writeFile(join(scratch, path), body)
}

const post = (cf: string, kind: CalendarPost['kind'] = 'carousel'): CalendarPost => ({
  id: calendarId(cf, kind),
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
  it('uses the ReelForge handoff for a delivery and prefers the current project series when available', async () => {
    await file('out/scheduled/2026-12-21-fern-care/handoff.json', JSON.stringify({ series: 'Garden lab' }))
    await file('renders/moss/handoff.json', JSON.stringify({ series: '  Weekend projects  ' }))
    await file('renders/ivy/handoff.json', JSON.stringify({ series: 'Previous name' }))
    await file('content/approved/ivy/copy.json', JSON.stringify({ series: 'Indoor plants' }))
    await file('renders/oak/handoff.json', JSON.stringify({ series: 42 }))
    const { posts } = await enrich(['fern-care', 'moss', 'ivy', 'oak'].map(name => post(`scheduled/2026-12-21-${name}`)))
    expect(posts.map(p => p.series)).toEqual(['Garden lab', 'Weekend projects', 'Indoor plants', undefined])
  })

  it('uses native metadata when the project series is blank', async () => {
    await file('content/approved/fern-care/copy.json', JSON.stringify({ series: '  ' }))
    await file('renders/fern-care/handoff.json', JSON.stringify({ series: '  Garden lab  ' }))
    const { posts } = await enrich([post('scheduled/2026-12-21-fern-care')])
    expect(posts[0]).toMatchObject({
      series: 'Garden lab',
      kind: 'carousel',
      date: '2026-12-21',
    })
  })

  it('keeps the editorial series distinct from the model and the media format', async () => {
    await file('content/approved/fern-care/copy.json', JSON.stringify({
      series: '  Garden lab  ', format: 'explainer', formats: ['carousel'],
    }))
    await file('content/drafts/2026-12-22-ivy/copy.json', JSON.stringify({ series: '  ' }))
    const [fern, ivy, oak] = (await enrich([
      post('scheduled/2026-12-21-fern-care'), post('drafts/2026-12-22-ivy'), post('drafts/2026-12-23-oak'),
    ])).posts
    expect(fern).toMatchObject({ series: 'Garden lab', kind: 'carousel' })
    expect(ivy).not.toHaveProperty('series')
    expect(oak).not.toHaveProperty('series')
  })

  it('names a scheduled post by the title of its copy.json, with its hook and the first line of its caption', async () => {
    await file(
      'content/approved/fern-care/copy.json',
      JSON.stringify({ title: 'Caring for ferns', name: 'Ferns', hook: 'Your fern is thirsty', caption: '\nWater twice a week.\nMore below.' }),
    )

    const [details] = (await enrich([post('scheduled/2026-12-21-fern-care')])).posts

    expect(details).toMatchObject({ name: 'Caring for ferns', hook: 'Your fern is thirsty', caption: 'Water twice a week.' })
  })

  it('shows the hook once: a caption that opens with the hook gives its next line', async () => {
    await file(
      'content/approved/fern-care/copy.json',
      JSON.stringify({ title: 'Ferns', hook: 'Your fern is thirsty', caption: 'Your fern is THIRSTY! 🌿\n\nWater twice a week.' }),
    )
    await file('content/approved/moss/copy.json', JSON.stringify({ hook: 'Moss grows anywhere' }))
    await file('renders/moss/caption.txt', 'Moss grows anywhere.')
    await file(
      'content/approved/ivy/copy.json',
      JSON.stringify({ hook: 'Ivy climbs fast', caption: 'Ivy climbs fast, two metres a year.\nPrune it in spring.' }),
    )
    await file('content/approved/oak/copy.json', JSON.stringify({ hook: 'Oak lives long', caption: 'Oak lives longer than you think.' }))

    const [fern, moss, ivy, oak] = (
      await enrich(['fern-care', 'moss', 'ivy', 'oak'].map((name) => post(`scheduled/2026-12-21-${name}`)))
    ).posts

    expect(fern).toMatchObject({ hook: 'Your fern is thirsty', caption: 'Water twice a week.' })
    expect(ivy.caption).toBe('Prune it in spring.')
    // Only whole words of the hook count: "long" is not "longer".
    expect(oak.caption).toBe('Oak lives longer than you think.')
    expect(moss.hook).toBe('Moss grows anywhere')
    expect(moss).not.toHaveProperty('caption')
  })

  it('falls back to the name of copy.json, and to caption.txt of the post folder', async () => {
    await file('content/drafts/2026-12-21-moss/copy.json', JSON.stringify({ name: 'Moss walls' }))
    await file('out/scheduled/2026-12-21-moss/caption.txt', 'Moss grows anywhere.\nSecond line.')

    const [project, scheduled] = (await enrich([post('drafts/2026-12-21-moss'), post('scheduled/2026-12-21-moss', 'reel')])).posts

    expect(project).toMatchObject({ name: 'Moss walls' })
    expect(project.caption).toBeUndefined()
    expect(scheduled).toMatchObject({ name: 'Moss walls', caption: 'Moss grows anywhere.' })
  })

  it('counts the slides of a carousel from its rendered slide files, else from the slides of copy.json', async () => {
    for (let n = 1; n <= 11; n++) await file(`out/scheduled/2026-12-21-big/post-${n}.${n === 4 ? 'mp4' : 'jpg'}`, 'x')
    await file('out/scheduled/2026-12-21-big/post-cover.jpg', 'x')
    await file('out/scheduled/2026-12-21-big/image.jpg', 'x')
    for (let n = 1; n <= 3; n++) await file(`renders/small/post-${n}.jpg`, 'x')
    await file('content/drafts/2026-12-21-plain/copy.json', JSON.stringify({ slides: [{}, {}, {}, {}, {}] }))

    const posts = (
      await enrich([
        post('scheduled/2026-12-21-big'),
        post('scheduled/2026-12-21-small'),
        post('drafts/2026-12-21-plain'),
        post('scheduled/2026-12-21-big', 'reel'),
      ])
    ).posts

    expect(posts.map((p) => p.slides)).toEqual([11, 3, 5, undefined])
  })

  it('marks a planned post with no rendered file of its format as not rendered', async () => {
    for (let n = 1; n <= 2; n++) await file(`out/scheduled/2026-12-21-done/post-${n}.jpg`, 'x')
    await file('out/scheduled/2026-12-21-done/reel.mp4', 'x')
    await file('out/scheduled/2026-12-21-bare/caption.txt', 'Only a caption.')
    await file('content/approved/2026-12-21-bare/copy.json', JSON.stringify({ slides: [{}, {}, {}] }))

    const posts = (
      await enrich([
        post('scheduled/2026-12-21-done'),
        post('scheduled/2026-12-21-done', 'reel'),
        post('scheduled/2026-12-21-bare'),
        post('scheduled/2026-12-21-bare', 'reel'),
        { ...post('scheduled/2026-12-21-bare'), state: 'queued' },
      ])
    ).posts

    expect(posts.map((p) => p.unrendered)).toEqual([undefined, undefined, true, true, undefined])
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

    expect(withPreview.preview).toBe(`/api/preview?id=${encodeURIComponent(calendarId('scheduled/2026-12-21-fern-care', 'carousel'))}`)
    expect(without).not.toHaveProperty('preview')
  })
})
