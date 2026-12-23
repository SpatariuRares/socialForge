// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readAnalytics } from '../server/analytics/insights'
import type { AnalyticsData } from '../shared/analytics'
import AnalyticsView from '../src/analytics/AnalyticsView.vue'

const reel = {
  reel: {
    id: '17900000001',
    permalink: 'https://www.instagram.com/reel/EXAMPLE1/',
    published: '2026-11-20T12:30:00+01:00',
    hook: 'How does vesting work?',
    readings: {
      '2': { at: '2026-11-22T12:00:00+00:00', age_days: 2, metrics: { views: 300, reach: 200 } },
      '7': { at: '2026-11-27T11:30:00+00:00', age_days: 7, metrics: { views: 1200, reach: 950, likes: 30, comments: 2, saved: 42, shares: 18, ig_reels_avg_watch_time: 11400 } },
    },
  },
}
const carousel = {
  carousel: { id: '17900000002', published: '2026-11-25T09:00:00+01:00', readings: { '2': { at: '2026-11-27T09:00:00+00:00', age_days: 2, metrics: { views: 500, reach: 400, total_interactions: 20 } } } },
}

let dir: string | undefined
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
  dir = undefined
  vi.unstubAllGlobals()
})

async function contentFolder(files: Record<string, unknown>): Promise<string> {
  dir = await mkdtemp(join(tmpdir(), 'studio-analytics-'))
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(dir, path), { recursive: true })
    await writeFile(join(dir, path, 'insights.json'), typeof content === 'string' ? content : JSON.stringify(content))
  }
  return dir
}

describe('readAnalytics', () => {
  it('reads every insights.json in stateless and state folders, each post at its latest reading, newest first', async () => {
    const contentDir = await contentFolder({ 'published/vesting': reel, 'carousel-post': carousel })
    const data = await readAnalytics({ contentDir })
    expect(data.configured).toBe(true)
    expect(data.problems).toEqual([])
    expect(data.posts.map((post) => [post.path, post.format, post.day, post.metrics.views])).toEqual([
      ['carousel-post', 'carousel', 2, 500],
      ['published/vesting', 'reel', 7, 1200],
    ])
    expect(data.posts[1]).toMatchObject({ days: [2, 7], hook: 'How does vesting work?', permalink: 'https://www.instagram.com/reel/EXAMPLE1/' })
  })

  it('lists a file it cannot read and still shows the others', async () => {
    const contentDir = await contentFolder({ 'published/vesting': reel, 'published/broken': '{ not json', 'published/odd': { reel: 3 } })
    const data = await readAnalytics({ contentDir })
    expect(data.posts.map((post) => post.path)).toEqual(['published/vesting'])
    expect(data.problems).toEqual([
      { path: 'published/broken/insights.json', reason: 'insights.json is not valid JSON' },
      { path: 'published/odd/insights.json', reason: 'the reel entry is not an object' },
    ])
  })

  it('says why there is nothing without a content folder', async () => {
    const data = await readAnalytics(undefined)
    expect(data).toMatchObject({ configured: false, posts: [], problems: [] })
    expect(data.reason).toContain('content folder')
  })
})

describe('AnalyticsView', () => {
  async function mountWith(data: AnalyticsData) {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(data)))
    vi.stubGlobal('fetch', fetchMock)
    const wrapper = mount(AnalyticsView)
    await flushPromises()
    return { wrapper, fetchMock }
  }

  it('shows the totals and one row per post, sorted by views', async () => {
    const contentDir = await contentFolder({ 'published/vesting': reel, 'carousel-post': carousel })
    const { wrapper, fetchMock } = await mountWith(await readAnalytics({ contentDir }))
    expect(fetchMock).toHaveBeenCalledWith('/api/analytics')
    const totals = wrapper.findAll('.total').map((total) => total.text())
    expect(totals[0]).toContain('2')
    expect(totals[1]).toContain('1,700')
    const rows = wrapper.findAll('tbody tr').map((row) => row.get('th').text())
    expect(rows[0]).toContain('How does vesting work?')
    expect(rows[1]).toContain('carousel-post')
    expect(wrapper.get('tbody tr').find('a').attributes('href')).toBe('https://www.instagram.com/reel/EXAMPLE1/')
    wrapper.unmount()
  })

  it('filters by format and sorts by another column', async () => {
    const contentDir = await contentFolder({ 'published/vesting': reel, 'carousel-post': carousel })
    const { wrapper } = await mountWith(await readAnalytics({ contentDir }))
    await wrapper.findAll('.formats button').find((button) => button.text() === 'Carousel')!.trigger('click')
    expect(wrapper.findAll('tbody tr')).toHaveLength(1)
    await wrapper.findAll('.formats button').find((button) => button.text() === 'All')!.trigger('click')
    await wrapper.findAll('thead .sort').find((button) => button.text().startsWith('Engagement'))!.trigger('click')
    expect(wrapper.findAll('tbody tr')[0].get('th').text()).toContain('How does vesting work?')
    wrapper.unmount()
  })

  it('says when there are no readings yet', async () => {
    const { wrapper } = await mountWith({ configured: true, posts: [], problems: [] })
    expect(wrapper.text()).toContain('No readings yet')
    wrapper.unmount()
  })
})
