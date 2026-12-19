import { describe, expect, it } from 'vitest'
import { mergeCalendars } from '../server/calendar'
import type { CalendarPost } from '../shared/calendar'

function post(id: string, date: string, time?: string): CalendarPost {
  return { id, cf: id, name: id, kind: 'reel', date, ...(time ? { time } : {}), state: 'queued' }
}

describe('mergeCalendars ordering', () => {
  it('puts the posts of every source on one calendar, by day and time', async () => {
    const source = mergeCalendars([
      async () => ({ posts: [post('b', '2026-12-21'), post('d', '2026-12-22')] }),
      async () => ({ posts: [post('c', '2026-12-21', '18:30'), post('a', '2026-12-21', '12:30')] }),
    ])

    expect((await source()).posts.map((p) => p.id)).toEqual(['b', 'a', 'c', 'd'])
  })
})
