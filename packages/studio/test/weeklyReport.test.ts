import { describe, expect, it } from 'vitest'
import type { AnalyticsPost } from '../shared/analytics'
import { lastFullWeek, weeklyBrief, weeklyReport } from '../shared/weeklyReport'

/** A post with its readings by day; `published` is ISO 8601 with its offset. */
function post(path: string, format: AnalyticsPost['format'], published: string, readings: Record<number, Record<string, number | null>>): AnalyticsPost {
  const days = Object.keys(readings).map(Number).sort((a, b) => a - b)
  const day = days.at(-1)
  return {
    path,
    format,
    published,
    days,
    ...(day !== undefined && { day }),
    metrics: day === undefined ? {} : readings[day],
    readings: Object.fromEntries(Object.entries(readings).map(([d, metrics]) => [String(d), metrics])),
  }
}

const ROME = 'Europe/Rome'

describe('the weekly report', () => {
  it('compares each post of the week with the median of the same format read on the same day', () => {
    const posts = [
      post('published/old-1', 'reel', '2026-11-30T12:30:00+01:00', { 7: { views: 100, reach: 80 } }),
      post('published/old-2', 'reel', '2026-12-03T12:30:00+01:00', { 7: { views: 300, reach: 200 } }),
      post('published/old-3', 'reel', '2026-12-06T12:30:00+01:00', { 7: { views: 200, reach: 100 } }),
      post('published/this-week', 'reel', '2026-12-16T18:30:00+01:00', { 2: { views: 50 }, 7: { views: 400, reach: 150 } }),
    ]

    const report = weeklyReport(posts, { week: '2026-12-17', timeZone: ROME })

    expect(report.week).toEqual({ start: '2026-12-14', end: '2026-12-20' })
    expect(report.rows).toHaveLength(1)
    const row = report.rows[0]
    expect(row.path).toBe('published/this-week')
    expect(row.day).toBe(7)
    expect(row.baseline).toBe(3)
    expect(row.metrics.views).toEqual({ value: 400, median: 200, ratio: 2, count: 3 })
    expect(row.metrics.reach).toEqual({ value: 150, median: 100, ratio: 1.5, count: 3 })
  })

  it('reads the week on the profile time zone, Monday to Sunday', () => {
    const posts = [
      // Sunday 20 Dec at 23:30 in Rome: in the week.
      post('published/sunday-night', 'carousel', '2026-12-20T22:30:00Z', { 2: { views: 10 } }),
      // Monday 21 Dec at 00:30 in Rome, still Sunday in UTC: the next week.
      post('published/monday-early', 'carousel', '2026-12-20T23:30:00Z', { 2: { views: 10 } }),
      // Sunday 13 Dec at 23:30 in Rome: the week before.
      post('published/week-before', 'carousel', '2026-12-13T22:30:00Z', { 2: { views: 10 } }),
    ]

    const report = weeklyReport(posts, { week: '2026-12-14', timeZone: ROME })

    expect(report.rows.map((row) => row.path)).toEqual(['published/sunday-night'])
  })

  it('takes the median over earlier posts of the same format only, never the week itself', () => {
    const posts = [
      post('published/old-reel', 'reel', '2026-12-01T12:00:00+01:00', { 7: { views: 9000 } }),
      post('published/old-carousel-1', 'carousel', '2026-12-02T12:00:00+01:00', { 7: { views: 100 } }),
      post('published/old-carousel-2', 'carousel', '2026-12-03T12:00:00+01:00', { 7: { views: 300 } }),
      post('published/old-carousel-3', 'carousel', '2026-12-04T12:00:00+01:00', { 2: { views: 5 } }),
      post('published/old-carousel-4', 'carousel', '2026-12-05T12:00:00+01:00', { 7: { views: 200 } }),
      post('published/same-week', 'carousel', '2026-12-14T12:00:00+01:00', { 7: { views: 5000 } }),
      post('published/this-one', 'carousel', '2026-12-15T12:00:00+01:00', { 7: { views: 400 } }),
    ]

    const row = weeklyReport(posts, { week: '2026-12-15', timeZone: ROME }).rows.find((entry) => entry.path === 'published/this-one')

    // old-carousel-3 has no day-7 reading, the reel is another format, same-week is in the week.
    expect(row?.baseline).toBe(3)
    expect(row?.metrics.views).toEqual({ value: 400, median: 200, ratio: 2, count: 3 })
  })

  it('reports saves, shares, interactions, engagement, follows and a reel’s watch time in seconds', () => {
    const history = [1, 2, 3].map((n) =>
      post(`published/old-${n}`, 'reel', `2026-12-0${n}T12:00:00+01:00`, {
        7: { reach: 100, saved: 2, shares: 1, total_interactions: 10, follows: 1, ig_reels_avg_watch_time: 4000 },
      }),
    )
    const week = post('published/week', 'reel', '2026-12-15T12:00:00+01:00', {
      // No total_interactions: likes, comments, saves and shares are summed.
      7: { reach: 200, likes: 20, comments: 4, saved: 6, shares: 2, follows: 3, ig_reels_avg_watch_time: 6000 },
    })

    const { metrics } = weeklyReport([...history, week], { week: '2026-12-15', timeZone: ROME }).rows[0]

    expect(metrics.saved).toEqual({ value: 6, median: 2, ratio: 3, count: 3 })
    expect(metrics.shares).toEqual({ value: 2, median: 1, ratio: 2, count: 3 })
    expect(metrics.interactions).toEqual({ value: 32, median: 10, ratio: 3.2, count: 3 })
    // 32 ÷ 200 = 16% against 10 ÷ 100 = 10%.
    expect(metrics.engagement).toEqual({ value: 16, median: 10, ratio: 1.6, count: 3 })
    expect(metrics.follows).toEqual({ value: 3, median: 1, ratio: 3, count: 3 })
    expect(metrics.watch).toEqual({ value: 6, median: 4, ratio: 1.5, count: 3 })
  })

  it('gives no median until three earlier posts of the format were read on that day', () => {
    const posts = [
      post('published/old-1', 'image', '2026-12-01T12:00:00+01:00', { 7: { views: 100 } }),
      post('published/old-2', 'image', '2026-12-02T12:00:00+01:00', { 7: { views: 300 } }),
      post('published/week', 'image', '2026-12-15T12:00:00+01:00', { 7: { views: 400 } }),
    ]

    const row = weeklyReport(posts, { week: '2026-12-15', timeZone: ROME }).rows[0]

    expect(row.baseline).toBe(2)
    expect(row.metrics.views).toEqual({ value: 400, count: 2 })
  })

  it('lists the week in publishing order, and its posts without a reading yet apart', () => {
    const posts = [
      post('published/friday', 'carousel', '2026-12-18T12:00:00+01:00', { 2: { views: 10 } }),
      post('published/sunday-unread', 'reel', '2026-12-20T18:30:00+01:00', {}),
      post('published/monday', 'reel', '2026-12-14T12:00:00+01:00', { 7: { views: 10 } }),
    ]

    const report = weeklyReport(posts, { week: '2026-12-20', timeZone: ROME })

    expect(report.rows.map((row) => row.path)).toEqual(['published/monday', 'published/friday'])
    expect(report.unread).toEqual([{ path: 'published/sunday-unread', format: 'reel', published: '2026-12-20T18:30:00+01:00' }])
  })
})

describe('the weekly report with odd data', () => {
  it('leaves out a post whose publication time cannot be read, instead of failing', () => {
    const posts = [
      post('published/odd', 'reel', 'tbd', { 7: { views: 10 } }),
      post('published/fine', 'reel', '2026-12-15T12:00:00+01:00', { 7: { views: 10 } }),
    ]

    expect(weeklyReport(posts, { week: '2026-12-15', timeZone: ROME }).rows.map((row) => row.path)).toEqual(['published/fine'])
  })

  it('reads a day without a time as that day, in any time zone', () => {
    const posts = [post('instagram/1', 'carousel', '2026-12-14', { 2: { views: 10 } })]

    const report = weeklyReport(posts, { week: '2026-12-14', timeZone: 'America/New_York' })

    expect(report.rows.map((row) => row.path)).toEqual(['instagram/1'])
  })

  it('counts the earlier posts of each metric, and warns for a metric whose median is missing', () => {
    const history = [1, 2, 3].map((n) => post(`published/old-${n}`, 'reel', `2026-12-0${n}T12:00:00+01:00`, { 7: { views: 100, ...(n === 1 && { follows: 1 }) } }))
    const report = weeklyReport([...history, post('published/week', 'reel', '2026-12-15T12:00:00+01:00', { 7: { views: 200, follows: 4 } })], { week: '2026-12-15', timeZone: ROME })
    const { metrics } = report.rows[0]

    expect(metrics.views).toEqual({ value: 200, median: 100, ratio: 2, count: 3 })
    expect(metrics.follows).toEqual({ value: 4, count: 1 })
    expect(weeklyBrief(report)).toContain('Warning: 1 post has numbers without a median')
  })
})

describe('the default week', () => {
  it('is the last full week before today, Monday to Sunday', () => {
    expect(lastFullWeek('2026-12-25')).toBe('2026-12-14')
    expect(lastFullWeek('2026-12-21')).toBe('2026-12-14')
    expect(lastFullWeek('2026-12-20')).toBe('2026-12-07')
  })
})

describe('the brief for an AI model', () => {
  const history = [1, 2, 3].map((n) => post(`published/old-${n}`, 'reel', `2026-12-0${n}T12:00:00+01:00`, { 7: { views: 100, reach: 80 } }))
  const report = weeklyReport(
    [
      ...history,
      { ...post('published/strong', 'reel', '2026-12-15T12:30:00+01:00', { 7: { views: 250, reach: 80 } }), hook: 'Claude si sta cagando addosso?\nsecond line', permalink: 'https://www.instagram.com/reel/X/' },
      post('published/unread', 'carousel', '2026-12-19T12:30:00+01:00', {}),
    ],
    { week: '2026-12-15', timeZone: ROME },
  )
  const brief = weeklyBrief(report, { handle: 'spat.i00', timeZone: ROME })

  it('says what to analyse and how the medians are taken', () => {
    expect(brief).toContain('# Weekly report: @spat.i00, 2026-12-14 to 2026-12-20')
    expect(brief).toMatch(/median of the earlier posts of the same format, read on the same day/i)
    expect(brief).toMatch(/what worked, what did not, and what to try next week/i)
  })

  it('gives each post with its hook, link and every metric beside its median', () => {
    expect(brief).toContain('## published/strong (reel, Tue 15 Dec, read on day 7, 3 earlier posts read that day)')
    expect(brief).toContain('Hook: Claude si sta cagando addosso?')
    expect(brief).not.toContain('second line')
    expect(brief).toContain('https://www.instagram.com/reel/X/')
    expect(brief).toContain('| Views | 250 | 100 | ×2.5 | 3 |')
    expect(brief).toContain('| Reach | 80 | 80 | ×1 | 3 |')
  })

  it('warns the model when a post has no median, and asks it not to judge that post against the account', () => {
    const young = weeklyReport(
      [post('published/first', 'carousel', '2026-12-15T12:00:00+01:00', { 7: { views: 90 } })],
      { week: '2026-12-15', timeZone: ROME },
    )
    const text = weeklyBrief(young)
    expect(text).toContain('Warning: 1 post has numbers without a median: fewer than 3 earlier posts of its format had them on the same day.')
    expect(text).toMatch(/do not call it above or below the account's usual/i)
    expect(brief).not.toContain('Warning:')
  })

  it('names the posts without a reading yet', () => {
    expect(brief).toContain('Not read yet: published/unread (carousel)')
  })

  it('ends with the report as JSON, for a model that reads data', () => {
    const json = brief.split('```json\n')[1]?.split('\n```')[0]
    expect(JSON.parse(json ?? '')).toEqual(report)
  })
})
