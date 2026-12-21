import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { placeInstagramMedia, type InstagramMedia } from '../server/publishing/sources/instagram'
import { calendarId } from '../shared/postIdentity'

const planned: CalendarPost = {
  id: calendarId('drafts/2026-12-20-freehand-bitter-lesson', 'carousel'),
  cf: 'drafts/2026-12-20-freehand-bitter-lesson',
  name: 'Freehand bitter lesson',
  kind: 'carousel',
  date: '2026-12-20',
  state: 'planned',
  dateSource: 'folder',
}
const handPublished: InstagramMedia = {
  id: '2001',
  timestamp: '2026-12-20T08:15:00+0000',
  media_type: 'CAROUSEL_ALBUM',
  media_product_type: 'FEED',
  permalink: 'https://www.instagram.com/p/FREEHAND/',
  caption: 'The bitter lesson, drawn freehand.\n\n#ai #research',
}
const captions = new Map([[planned.id, 'The bitter lesson, drawn freehand.\nWhy scale beats cleverness.']])

describe('placeInstagramMedia, posts published elsewhere', () => {
  it('matches a dated post by its day, then its caption, and shows it published elsewhere', () => {
    const [post, ...offPlan] = placeInstagramMedia([planned], [handPublished], { timeZone: 'UTC', captions })

    expect(offPlan).toEqual([])
    expect(post).toEqual({
      ...planned,
      state: 'published',
      publishedElsewhere: true,
      published: { media: '2001', permalink: 'https://www.instagram.com/p/FREEHAND/' },
    })
  })

  it('leaves the post planned and the media off-plan when the caption differs', () => {
    const other = { ...handPublished, caption: 'Something else entirely.\n\n#art' }

    const [post, offPlan] = placeInstagramMedia([planned], [other], { timeZone: 'UTC', captions })

    expect(post).toEqual(planned)
    expect(offPlan).toMatchObject({
      id: calendarId('instagram/2001', 'carousel'), name: 'Something else entirely.', offPlan: true,
      state: 'published', published: { permalink: handPublished.permalink },
    })
  })

  it('never matches by caption on another day', () => {
    const later = { ...handPublished, timestamp: '2026-12-21T08:15:00+0000' }

    const [post] = placeInstagramMedia([planned], [later], { timeZone: 'UTC', captions })

    expect(post).toEqual(planned)
  })

  it('matches nothing when two media of the day carry the caption (ambiguous)', () => {
    const twin = { ...handPublished, id: '2002', timestamp: '2026-12-20T10:00:00+0000', permalink: 'https://www.instagram.com/p/TWIN/' }

    const posts = placeInstagramMedia([planned], [handPublished, twin], { timeZone: 'UTC', captions })

    expect(posts[0]).toEqual(planned)
    expect(posts.slice(1).map((post) => post.id)).toEqual([calendarId('instagram/2001', 'carousel'), calendarId('instagram/2002', 'carousel')])
  })

  it('matches nothing when two posts of the day carry the caption (ambiguous)', () => {
    const twin = { ...planned, id: calendarId('approved/2026-12-20-freehand-twin', 'carousel'), cf: 'approved/2026-12-20-freehand-twin' }
    const both = new Map([...captions, [twin.id, 'The bitter lesson, drawn freehand.']])

    const posts = placeInstagramMedia([planned, twin], [handPublished], { timeZone: 'UTC', captions: both })

    expect(posts.slice(0, 2)).toEqual([planned, twin])
    expect(posts[2]).toMatchObject({ offPlan: true })
  })

  it('never matches a queued post or a post without a caption', () => {
    const queued = { ...planned, state: 'queued' as const, queueItem: 'item-1' }

    expect(placeInstagramMedia([queued], [handPublished], { timeZone: 'UTC', captions })[0]).toEqual(queued)
    expect(placeInstagramMedia([planned], [handPublished], { timeZone: 'UTC' })[0]).toEqual(planned)
  })
})
