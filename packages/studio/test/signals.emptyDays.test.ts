import { describe, expect, it } from 'vitest'
import { emptyDays } from '../server/signals/emptyDays'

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
})
