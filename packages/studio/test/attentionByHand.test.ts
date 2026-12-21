import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { withAttention, withReadiness } from '../server/publishing/attention'
import { exampleContentDir } from './contract'
import { calendarId } from '../shared/postIdentity'

describe('a post published by hand', () => {
  it('is published, never overdue, when its content post is in published without publication.json', async () => {
    // The contract example was moved with mark-published, so it has no publication.json.
    const scheduled: CalendarPost = {
      id: calendarId('next/2026-12-19-example-by-hand', 'carousel'), cf: 'next/2026-12-19-example-by-hand', name: 'example-by-hand',
      kind: 'carousel', date: '2026-12-19', state: 'planned', dateSource: 'folder',
    }
    const load = withAttention(withReadiness(async () => ({ posts: [scheduled] }), { contentDir: exampleContentDir }), {
      today: () => '2026-12-21',
    })
    const data = await load()
    expect(data.posts[0].readiness).toBe('published')
    expect(data.posts[0].overdue).toBeUndefined()
    expect(data.attention).toEqual([])
  })
})
