import { describe, expect, it } from 'vitest'
import type { CalendarPost } from '../shared/calendar'
import { browserKey, calendarId, contentId, datedFolderName, follow, isFolderOf, parseCalendarId, queueCalendarId, samePost } from '../shared/postIdentity'

describe('the calendar id of a post', () => {
  it('names a post folder by its cf and format, and a queue item by its id', () => {
    expect(calendarId('scheduled-reels/2027-03-05-harbour', 'reel')).toBe('scheduled-reels/2027-03-05-harbour#reel')
    expect(queueCalendarId('2027-03-05-harbour-reel')).toBe('queue#2027-03-05-harbour-reel')
  })

  it('reads back what it builds', () => {
    expect(parseCalendarId(calendarId('drafts/seed', 'carousel'))).toEqual({ source: 'folder', cf: 'drafts/seed', kind: 'carousel' })
    expect(parseCalendarId(queueCalendarId('a#b'))).toEqual({ source: 'queue', itemId: 'a#b' })
  })

  it('reads nothing from a bare post id or an unknown format', () => {
    expect(parseCalendarId('seed')).toBeUndefined()
    expect(parseCalendarId('drafts/seed#story')).toBeUndefined()
  })
})

const post = (over: Partial<CalendarPost> & Pick<CalendarPost, 'id' | 'cf'>): CalendarPost => ({ name: 'Harbour', kind: 'reel', date: '2027-03-05', state: 'planned', ...over })
const planned = post({ id: calendarId('scheduled-reels/2027-03-05-harbour', 'reel'), cf: 'scheduled-reels/2027-03-05-harbour', dateSource: 'folder' })
const queued = post({
  id: queueCalendarId('2027-03-05-harbour-reel'), cf: planned.cf, state: 'queued', dateSource: 'queue', queueItem: '2027-03-05-harbour-reel',
  alsoIn: [{ dateSource: 'folder', cf: planned.cf }],
})

describe('the folder names of a post', () => {
  it('give the content id of a dated, undated or nested folder', () => {
    expect(contentId('scheduled-reels/2027-03-05-harbour')).toBe('harbour')
    expect(contentId('drafts/harbour')).toBe('harbour')
    expect(contentId('2027-03-05-harbour')).toBe('harbour')
  })

  it('date a content id and recognise its delivery folders', () => {
    expect(datedFolderName('2027-03-05', 'harbour')).toBe('2027-03-05-harbour')
    expect(['harbour', 'senza-data-harbour', '2027-03-05-harbour'].every((name) => isFolderOf(name, 'harbour'))).toBe(true)
    expect(isFolderOf('harbour-2', 'harbour')).toBe(false)
  })

  it('tell the same post across sources, never two dated folders of different days', () => {
    expect(samePost('scheduled-reels/2027-03-05-harbour', 'approved/harbour')).toBe(true)
    expect(samePost('a/2027-03-05-harbour', 'b/2027-03-06-harbour')).toBe(false)
    expect(samePost('', '')).toBe(false)
  })
})

describe('following a post across a reload', () => {
  it('keeps the post with the same id', () => {
    expect(follow(planned, [queued, { ...planned }])).toEqual(planned)
  })

  it('goes to the queue item that took a scheduled post over, and back', () => {
    expect(follow(planned, [queued])).toBe(queued)
    expect(follow(planned.id, [queued])).toBe(queued)
    expect(follow(queued, [planned])).toBe(planned)
  })

  it('does not jump to another post of the same folder that neither lists, nor to another format', () => {
    const again = post({ ...queued, id: queueCalendarId('2027-03-05-harbour-reel-2'), alsoIn: undefined })
    expect(follow({ ...queued, alsoIn: undefined }, [again])).toBeUndefined()
    expect(follow(planned, [{ ...queued, kind: 'carousel' }])).toBeUndefined()
    expect(follow(queued.id, [planned])).toBeUndefined()
  })
})

describe('the browser key of a post', () => {
  it('stays the same when the post moves to another day or becomes a queue item', () => {
    const moved = post({ id: calendarId('scheduled-reels/2027-03-09-harbour', 'reel'), cf: 'scheduled-reels/2027-03-09-harbour' })
    expect(browserKey(moved)).toBe(browserKey(planned))
    expect(browserKey(queued)).toBe(browserKey(planned))
    expect(browserKey({ ...planned, kind: 'carousel' })).not.toBe(browserKey(planned))
  })

  it('is the id of a queue item without a folder', () => {
    expect(browserKey({ ...queued, cf: '' })).toBe(queued.id)
  })
})
