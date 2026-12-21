import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { lstat, mkdir, mkdtemp, readFile, readlink, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { mergeCalendars } from '../server/publishing/calendar'
import { withReadiness } from '../server/publishing/attention'
import { readProjectCalendar } from '../server/publishing/project'
import { readDatedFolders, type DatedFolder } from '../server/publishing/sources/datedFolders'
import { createPostRecorder, type PostRecorderOptions } from '../server/publishing/recordPost'
import type { InstagramMedia } from '../server/publishing/sources/instagram'
import { calendarId } from '../shared/postIdentity'

let root: string
let contentDir: string
let rendersDir: string
let folders: DatedFolder[]

const id = 'skill-github-dicembre'
const postId = calendarId(`programmati/2026-12-23-${id}`, 'carousel')
const scheduledDir = () => join(root, 'out/caroselli/programmati')
const publishedDir = () => join(root, 'out/caroselli/pubblicati')
const permalink = 'https://www.instagram.com/p/SKILL/'

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-record-delivery-'))
  contentDir = join(root, 'content')
  rendersDir = join(root, '.reelforge-renders')
  await write(join(contentDir, 'drafts', id, 'copy.json'), JSON.stringify({ formats: ['carousel'] }))
  const delivery = join(scheduledDir(), `2026-12-23-${id}`)
  await write(join(delivery, 'post-1.jpg'), 'slide')
  await write(join(delivery, 'delivery.json'), JSON.stringify({ folder: delivery }))
  await mkdir(publishedDir(), { recursive: true })
  await mkdir(rendersDir, { recursive: true })
  await symlink(`../out/caroselli/programmati/2026-12-23-${id}`, join(rendersDir, id))
  folders = [
    { label: 'programmati', dir: scheduledDir(), kind: 'carousel' },
    { label: 'pubblicati', dir: publishedDir(), kind: 'carousel', state: 'published' },
  ]
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const calendar = () => {
  const project = { contentDir }
  return withReadiness(mergeCalendars([() => readProjectCalendar(project), () => readDatedFolders(folders)]), project)
}

const recorder = (extra: Partial<PostRecorderOptions> = {}) =>
  createPostRecorder({
    loadCalendar: calendar(),
    files: { contentDir, rendersDir, datedFolders: folders },
    datedFolders: folders,
    account: 'example.page',
    timeZone: 'Europe/Rome',
    today: () => '2026-12-22',
    ...extra,
  })

describe('mark a draft with a dated delivery as published by hand', () => {
  it('previews every change: the post to published and the delivery to the published folder, renamed to the publication date', async () => {
    const outcome = await recorder().preview({ post: postId, permalink, at: '2026-12-21T19:05' })

    expect(outcome).toEqual({
      status: 'planned',
      publication: { url: permalink, date: '2026-12-21', account: 'example.page', formats: ['carousel'] },
      changes: [
        `Write drafts/${id}/publication.json`,
        `Move drafts/${id} to published/${id}`,
        `Move programmati/2026-12-23-${id} to pubblicati/2026-12-21-${id}`,
      ],
      verified: false,
    })
    expect((await lstat(join(scheduledDir(), `2026-12-23-${id}`))).isDirectory()).toBe(true)
  })

  it('records it: the post is published on its real day and no longer planned on the old one', async () => {
    const outcome = await recorder().record({ post: postId, permalink, at: '2026-12-21T19:05' })

    expect(outcome.status).toBe('recorded')
    const moved = join(publishedDir(), `2026-12-21-${id}`)
    expect(JSON.parse(await readFile(join(contentDir, 'published', id, 'publication.json'), 'utf8')).date).toBe('2026-12-21')
    expect(JSON.parse(await readFile(join(moved, 'delivery.json'), 'utf8'))).toEqual({ folder: moved })
    expect(resolve(rendersDir, await readlink(join(rendersDir, id)))).toBe(moved)
    const posts = (await calendar()()).posts
    expect(posts.map((post) => [post.date, post.state])).toEqual([['2026-12-21', 'published']])
  })

  it('refuses a publication date after today', async () => {
    const outcome = await recorder().preview({ post: postId, permalink, at: '2026-12-23T09:00' })

    expect(outcome).toEqual({ status: 'refused', problems: ['The publication date 2026-12-23 is after today.'] })
  })

  it('records the post when the profile has no published folder of its format, leaving the delivery where it is', async () => {
    folders = folders.slice(0, 1)

    const outcome = await recorder().record({ post: postId, permalink, at: '2026-12-21T19:05' })

    expect(outcome.status === 'recorded' && outcome.changes).toEqual([`Write drafts/${id}/publication.json`, `Move drafts/${id} to published/${id}`])
    expect((await calendar()()).posts.map((post) => [post.date, post.state])).toEqual([['2026-12-21', 'published']])
  })
})

describe('the pasted permalink and the account', () => {
  const media = (codes: string[]): InstagramMedia[] =>
    codes.map((code, index) => ({ id: String(index), timestamp: '2026-12-21T18:05:00+0000', media_type: 'CAROUSEL_ALBUM', permalink: `https://www.instagram.com/p/${code}/` }))

  it('verifies the permalink is a post of the account when Instagram can be read', async () => {
    const outcome = await recorder({ media: async () => media(['OTHER', 'SKILL']) }).preview({ post: postId, permalink, at: '2026-12-21T19:05' })

    expect(outcome).toMatchObject({ status: 'planned', verified: true })
  })

  it('refuses a permalink that is not a post of the account, after reading Instagram afresh', async () => {
    const asked: boolean[] = []
    const outcome = await recorder({
      media: async (fresh) => {
        asked.push(Boolean(fresh))
        return media(['OTHER'])
      },
    }).preview({ post: postId, permalink, at: '2026-12-21T19:05' })

    expect(outcome).toEqual({ status: 'refused', problems: [`${permalink} is not a post of @example.page on Instagram.`] })
    expect(asked).toEqual([false, true])
  })

  it('says the permalink could not be verified when Instagram cannot be read', async () => {
    const outcome = await recorder({ media: async () => ({ path: 'Instagram API', message: 'down' }) }).preview({ post: postId, permalink, at: '2026-12-21T19:05' })

    expect(outcome).toMatchObject({ status: 'planned', verified: false })
  })
})
