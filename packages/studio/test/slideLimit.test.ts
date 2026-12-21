import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProfileCalendar, type ProfileCalendarConfig } from '../server/publishing/profileCalendar'
import { calendarId } from '../shared/postIdentity'

/**
 * The slide limit reads the slide counts the details step finds in the post
 * folders, and the horizon of the signals: it is tested through the profile
 * calendar, in production order.
 */
let scratch: string
const path = (...parts: string[]) => join(scratch, ...parts)
const today = () => '2026-12-19'

/** A post folder with `slides` rendered slides (`post-<n>.jpg`), or a reel. */
async function folder(dir: string, name: string, slides = 0, files: string[] = []) {
  await mkdir(path(dir, name), { recursive: true })
  for (let slide = 1; slide <= slides; slide++) await writeFile(path(dir, name, `post-${slide}.jpg`), 'slide')
  for (const file of files) await writeFile(path(dir, name, file), 'media')
}

const overLimit = async (config: ProfileCalendarConfig) => {
  const data = await createProfileCalendar(config).forDisplay()
  return {
    flagged: data.posts.filter((post) => post.overSlideLimit).map((post) => post.id),
    attention: (data.attention ?? []).filter((item) => item.kind === 'over-10-slides'),
  }
}

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-slide-limit-'))
})
afterEach(() => rm(scratch, { recursive: true, force: true }))

describe('the slide limit', () => {
  it('flags carousels over 10 slides and lists those of the horizon in Needs attention', async () => {
    await folder('scheduled', '2026-12-10-past', 12)
    await folder('scheduled', '2026-12-20-ten', 10)
    await folder('scheduled', '2026-12-21-eleven', 11)
    await folder('scheduled', '2026-12-21-unknown')
    await folder('reels', '2026-12-22-reel', 14, ['reel.mp4'])

    const { flagged, attention } = await overLimit({
      datedFolders: [
        { label: 'scheduled', dir: path('scheduled'), kind: 'carousel' },
        { label: 'reels', dir: path('reels'), kind: 'reel' },
      ],
      signals: { postsPerDay: 1, reelQuota: 2, horizonDays: 3 },
      today,
    })

    expect(flagged).toEqual([calendarId('scheduled/2026-12-10-past', 'carousel'), calendarId('scheduled/2026-12-21-eleven', 'carousel')])
    expect(attention).toEqual([
      {
        kind: 'over-10-slides',
        post: calendarId('scheduled/2026-12-21-eleven', 'carousel'),
        date: '2026-12-21',
        message: '11 slides: the Instagram API publishes at most 10, so Studio cannot publish it automatically. Export it from its details and publish by hand',
      },
    ])
  })

  it('marks only the carousels not yet published by any source', async () => {
    await folder('scheduled', '2026-12-21-planned', 12)
    await folder('recorded', '2026-12-15-recorded', 12)
    await folder('scheduled', '2026-12-17-by-hand', 12)
    await folder('posted', '2026-12-18-moved', 12)
    // Published by hand: its content is in the project's published folder.
    await mkdir(path('content/published/by-hand'), { recursive: true })
    await writeFile(path('content/published/by-hand/copy.json'), '{"formats":["carousel"]}')

    const { flagged } = await overLimit({
      project: { contentDir: path('content') },
      datedFolders: [
        { label: 'scheduled', dir: path('scheduled'), kind: 'carousel' },
        { label: 'recorded', dir: path('recorded'), kind: 'carousel', state: 'published' },
        { label: 'posted', dir: path('posted'), kind: 'carousel' },
      ],
      attention: { publishedFolders: ['posted'], linkFolders: [] },
      today,
    })

    expect(flagged).toEqual([calendarId('scheduled/2026-12-21-planned', 'carousel')])
  })
})
