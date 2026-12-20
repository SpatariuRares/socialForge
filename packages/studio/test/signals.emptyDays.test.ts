import { describe, expect, it } from 'vitest'
import { emptyDays } from '../server/publishing/signals/emptyDays'

const post = (date: string, kind: 'reel' | 'carousel' | 'image' = 'image') => ({ date, kind })

describe('emptyDays', () => {
  it('flags each day from today to the last scheduled day that has no post', () => {
    const posts = [post('2026-12-19'), post('2026-12-21'), post('2026-12-24')]

    expect(emptyDays(posts, { today: '2026-12-19', postsPerDay: 1 })).toEqual([
      { date: '2026-12-20', count: 0 },
      { date: '2026-12-22', count: 0 },
      { date: '2026-12-23', count: 0 },
    ])
  })

  it('ignores days before today', () => {
    const posts = [post('2026-12-10'), post('2026-12-21')]

    expect(emptyDays(posts, { today: '2026-12-20', postsPerDay: 1 })).toEqual([{ date: '2026-12-20', count: 0 }])
  })

  it('flags nothing when no post is scheduled from today on', () => {
    expect(emptyDays([post('2026-12-10')], { today: '2026-12-19', postsPerDay: 1 })).toEqual([])
    expect(emptyDays([], { today: '2026-12-19', postsPerDay: 1 })).toEqual([])
  })

  it('flags days below a higher target, with their post count', () => {
    const posts = [post('2026-12-19'), post('2026-12-19'), post('2026-12-20')]

    expect(emptyDays(posts, { today: '2026-12-19', postsPerDay: 2 })).toEqual([{ date: '2026-12-20', count: 1 }])
  })

  it('crosses month ends', () => {
    const posts = [post('2026-12-31'), post('2027-01-02')]

    expect(emptyDays(posts, { today: '2026-12-31', postsPerDay: 1 })).toEqual([{ date: '2027-01-01', count: 0 }])
  })

  it('does not flag days that only repeat a format', () => {
    const posts = [post('2026-12-19', 'reel'), post('2026-12-20', 'reel')]

    expect(emptyDays(posts, { today: '2026-12-19', postsPerDay: 1 })).toEqual([])
  })

  describe('with a horizon', () => {
    it('flags empty days past the last scheduled post, up to today + the horizon', () => {
      const posts = [post('2026-12-19'), post('2026-12-20')]

      expect(emptyDays(posts, { today: '2026-12-19', postsPerDay: 1, horizonDays: 3 })).toEqual([
        { date: '2026-12-21', count: 0 },
        { date: '2026-12-22', count: 0 },
      ])
    })

    it('flags the whole horizon when nothing is scheduled, across the month end', () => {
      expect(emptyDays([post('2026-12-10')], { today: '2026-12-30', postsPerDay: 1, horizonDays: 2 })).toEqual([
        { date: '2026-12-30', count: 0 },
        { date: '2026-12-31', count: 0 },
        { date: '2027-01-01', count: 0 },
      ])
    })

    it('still runs to the last scheduled day when it lies past the horizon', () => {
      const posts = [post('2026-12-19'), post('2026-12-23')]

      expect(emptyDays(posts, { today: '2026-12-19', postsPerDay: 1, horizonDays: 1 }).map((day) => day.date)).toEqual([
        '2026-12-20',
        '2026-12-21',
        '2026-12-22',
      ])
    })
  })
})
