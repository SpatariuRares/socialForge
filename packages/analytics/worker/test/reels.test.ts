import { describe, expect, it } from 'vitest'
import { memoryBucket, runCollector, simulatedInsights, TEST_TOKEN, tokenFile } from './support'

const FOLLOW = 'analytics/follow.json'
const readingsOf = (id: string) => `analytics/readings/${id}.json`
const follow = (...posts: object[]) => ({ version: 1, posts })

/** Published at 08:15 on 1 Dec 2026 (UTC). */
const reel = { post: 'published/2026-12-01-bitter-lesson', format: 'reel', id: '17900000011', published: '2026-12-01T09:15:00+01:00' }

const REELS_METRICS = [
  'views', 'reach', 'saved', 'shares', 'likes', 'comments', 'total_interactions',
  'ig_reels_avg_watch_time', 'ig_reels_video_view_total_time', 'reels_skip_rate',
]
const FEED_METRICS = ['views', 'reach', 'saved', 'shares', 'likes', 'comments', 'total_interactions', 'follows', 'profile_visits']

describe('the collector reads a followed reel at days 2, 7 and 28', () => {
  it('asks the reel metrics and keeps their raw values, null where Instagram had none', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(reel) })
    const api = simulatedInsights({
      values: { '17900000011': { views: 4000, reach: 3100, saved: 0, shares: 25, ig_reels_avg_watch_time: 11400, reels_skip_rate: 38.2 } },
    })

    await runCollector('2026-12-03T09:15:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toEqual([{ media: '17900000011', metrics: REELS_METRICS, token: TEST_TOKEN }])
    expect(store.json(readingsOf('17900000011'))).toEqual({
      version: 1,
      id: '17900000011',
      format: 'reel',
      published: '2026-12-01T09:15:00+01:00',
      readings: {
        '2': {
          at: '2026-12-03T09:15:00.000Z',
          age_days: 2.04,
          metrics: {
            views: 4000, reach: 3100, saved: 0, shares: 25, likes: null, comments: null, total_interactions: null,
            ig_reels_avg_watch_time: 11400, ig_reels_video_view_total_time: null, reels_skip_rate: 38.2,
          },
        },
      },
    })
  })

  it('takes day 7 and day 28 in their windows, and nothing between them', async () => {
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(reel) })
    const api = simulatedInsights({ values: { '17900000011': { views: 10 } } })

    for (const at of ['2026-12-03T10:00:00Z', '2026-12-15T12:00:00Z', '2026-12-08T20:00:00Z', '2026-12-29T08:15:00Z'])
      await runCollector(at, { QUEUE: store.bucket }, api.fetch)

    expect(api.calls).toHaveLength(3)
    expect(Object.keys(store.json(readingsOf('17900000011')).readings)).toEqual(['2', '7', '28'])
  })

  it('keeps one entry per format for a post published as both a carousel and a reel', async () => {
    const carousel = { ...reel, format: 'carousel', id: '17900000012' }
    const store = memoryBucket({ 'token.json': tokenFile(), [FOLLOW]: follow(carousel, reel) })
    const api = simulatedInsights({
      values: { '17900000011': { views: 4000, ig_reels_avg_watch_time: 9000 }, '17900000012': { views: 1200, follows: 3 } },
    })

    await runCollector('2026-12-08T09:15:00Z', { QUEUE: store.bucket }, api.fetch)

    expect(api.calls.map(({ media, metrics }) => [media, metrics])).toEqual([
      ['17900000012', FEED_METRICS],
      ['17900000011', REELS_METRICS],
    ])
    const carouselFile = store.json(readingsOf('17900000012'))
    const reelFile = store.json(readingsOf('17900000011'))
    expect([carouselFile.format, carouselFile.readings['7'].metrics.views, carouselFile.readings['7'].metrics.follows]).toEqual(['carousel', 1200, 3])
    expect([reelFile.format, reelFile.readings['7'].metrics.views, reelFile.readings['7'].metrics.ig_reels_avg_watch_time]).toEqual(['reel', 4000, 9000])
    expect('follows' in reelFile.readings['7'].metrics).toBe(false)
    expect('ig_reels_avg_watch_time' in carouselFile.readings['7'].metrics).toBe(false)
  })
})
