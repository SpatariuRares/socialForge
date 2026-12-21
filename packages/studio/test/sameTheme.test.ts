import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { sameThemePairs } from '../server/publishing/signals/sameTheme'
import { calendarId } from '../shared/postIdentity'

function post(folder: string, date: string, themes?: string[], kind: CalendarPost['kind'] = 'reel'): CalendarPost {
  return { id: calendarId(`published/${folder}`, kind), cf: `published/${folder}`, name: folder, kind, date, state: 'published', themes }
}

describe('sameThemePairs', () => {
  it('flags two posts sharing a theme less than the threshold apart, and not those at the threshold', () => {
    const posts = [
      post('a', '2026-12-01', ['Glossary']),
      post('b', '2026-12-03', ['Glossary', 'Funding']),
      post('c', '2026-12-06', ['Glossary']),
    ]

    expect(sameThemePairs(posts, 3)).toEqual([{ theme: 'Glossary', posts: [calendarId('published/a', 'reel'), calendarId('published/b', 'reel')], days: 2 }])
  })

  it('flags two posts on the same day', () => {
    const posts = [post('b', '2026-12-10', ['Funding']), post('a', '2026-12-10', ['Funding'])]

    expect(sameThemePairs(posts, 3)).toEqual([{ theme: 'Funding', posts: [calendarId('published/b', 'reel'), calendarId('published/a', 'reel')], days: 0 }])
  })

  it('uses the configured threshold', () => {
    const posts = [post('a', '2026-12-01', ['Glossary']), post('c', '2026-12-06', ['Glossary'])]

    expect(sameThemePairs(posts, 3)).toEqual([])
    expect(sameThemePairs(posts, 7)).toEqual([{ theme: 'Glossary', posts: [calendarId('published/a', 'reel'), calendarId('published/c', 'reel')], days: 5 }])
  })

  it('raises no flag for posts without a theme or with different themes', () => {
    const posts = [post('a', '2026-12-01'), post('b', '2026-12-01', []), post('c', '2026-12-01', ['Glossary']), post('d', '2026-12-02', ['Funding'])]

    expect(sameThemePairs(posts, 3)).toEqual([])
  })

  it('does not pair the formats of one post folder with each other', () => {
    const posts = [post('a', '2026-12-01', ['Glossary'], 'reel'), post('a', '2026-12-01', ['Glossary'], 'carousel')]

    expect(sameThemePairs(posts, 3)).toEqual([])
  })
})
