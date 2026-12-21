import { describe, expect, it } from 'vitest'
import type { CalendarData, CalendarPost, Candidate } from '../shared/calendar'
import { dayRefusal, PAST_DAY_REFUSAL } from '../shared/postOffers'
import { withOffers, type PlanTargets } from '../server/publishing/offers'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

/** Every offer of a post decided over one calendar snapshot, as the server serves it. */
const today = '2026-12-21'
const base: CalendarPost = {
  id: calendarId('next/2026-12-22-foggy', 'carousel'), cf: 'next/2026-12-22-foggy', name: 'foggy', kind: 'carousel',
  date: '2026-12-22', state: 'planned', dateSource: 'folder',
}
const draft: CalendarPost = { ...base, readiness: 'draft' }
const ready: CalendarPost = { ...base, readiness: 'approved' }
const queued: CalendarPost = {
  ...base, id: queueCalendarId('2026-12-22-foggy-post'), state: 'queued', dateSource: 'queue', time: '18:30', queueItem: '2026-12-22-foggy-post', readiness: 'approved',
}
const published: CalendarPost = { ...queued, state: 'published', published: { media: '17' } }

const snapshot = (posts: CalendarPost[], fields: Partial<CalendarData> = {}): CalendarData => ({ posts, ...fields })
const offersOf = (data: CalendarData, plan?: PlanTargets) => withOffers(data, { today, plan }).posts[0].offers
/** A post whose folders planning can change, with a dated delivery and a drafts folder. */
const local = (post: CalendarPost, movable = true, unplannable = true): PlanTargets => ({
  posts: new Map([[post.id, { contentId: 'foggy', state: post.readiness === 'approved' ? 'approved' : 'draft', date: post.date, delivery: movable ? { folder: folder(), name: '2026-12-22-foggy', target: folder(), ...(unplannable ? { draft: folder() } : {}) } : undefined }]]),
  pool: new Map(),
})
const folder = () => ({ dir: '/planned', kind: 'carousel' as const, label: 'next' })
const LOCKED = 'Studio cannot change this post: its folders are not only on the calendar.'

describe('what a post offers', () => {
  it('offers to approve a local draft, to move it and to take it off the calendar', () => {
    expect(offersOf(snapshot([draft], { planning: true }), local(draft))).toEqual({
      approve: { ok: true },
      returnToDraft: { ok: false, reason: 'It is still a draft.' },
      move: { ok: true, by: 'plan' },
      unplan: { ok: true },
      publish: { ok: false, reason: 'Approve it first.' },
      unschedule: { ok: false, reason: 'It is not in the queue.' },
      markPublished: { ok: false, reason: 'This profile has no project to record it in.' },
      export: { ok: false, reason: 'Only a Ready carousel of more than 10 slides is exported to post by hand.' },
    })
  })

  it('says why planning cannot change a post', () => {
    const off = offersOf(snapshot([draft]))
    expect(off?.approve).toEqual({ ok: false, reason: 'Local editorial changes are off for this profile.' })
    const notLocal = offersOf(snapshot([draft], { planning: true }), { posts: new Map(), pool: new Map() })
    expect([notLocal?.approve, notLocal?.move, notLocal?.unplan]).toEqual([
      { ok: false, reason: LOCKED }, { ok: false, reason: LOCKED }, { ok: false, reason: LOCKED },
    ])
  })

  it('refuses a move and an unplan the folders do not allow, with the planner reasons', () => {
    const fixed = offersOf(snapshot([ready], { planning: true }), local(ready, false))
    expect(fixed?.returnToDraft).toEqual({ ok: true })
    expect(fixed?.move).toEqual({ ok: false, reason: 'This post has no movable delivery.' })
    expect(fixed?.unplan).toEqual({ ok: false, reason: 'This post has no drafts folder of its format to go back to.' })
    const noDrafts = offersOf(snapshot([ready], { planning: true }), local(ready, true, false))
    expect(noDrafts?.move).toEqual({ ok: true, by: 'plan' })
    expect(noDrafts?.unplan).toEqual({ ok: false, reason: 'This post has no drafts folder of its format to go back to.' })
  })

  it('offers Publish for a Ready post with a queue, and says whether it can go on its own day', () => {
    const queue = { scheduling: { times: ['18:30'] } }
    expect(offersOf(snapshot([ready], queue))?.publish).toEqual({ ok: true, onItsDay: true })
    expect(offersOf(snapshot([{ ...ready, date: '2026-12-20' }], queue))?.publish).toEqual({ ok: true, onItsDay: false })
    expect(offersOf(snapshot([ready]))?.publish).toEqual({ ok: false, reason: 'Connect the queue in Settings to publish it.', prepare: true })
    expect(offersOf(snapshot([{ ...ready, unrendered: true }], queue))?.publish).toEqual({ ok: false, reason: 'Not rendered: render it in ReelForge.' })
    expect(offersOf(snapshot([queued], queue))?.publish).toEqual({ ok: false, reason: 'It is already in the queue.' })
    expect(offersOf(snapshot([published], queue))?.publish).toEqual({ ok: false, reason: 'It is already out on Instagram.' })
  })

  it('sends a carousel of more than 10 slides to export instead of Publish', () => {
    const long = { ...ready, overSlideLimit: true as const }
    const offers = offersOf(snapshot([long], { scheduling: { times: [] }, recording: true }))
    expect(offers?.export).toEqual({ ok: true })
    expect(offers?.publish).toEqual({ ok: false, reason: 'The Instagram API takes at most 10 slides: export it and post it by hand.' })
    expect(offers?.markPublished).toEqual({ ok: true, by: 'manual' })
  })

  it('moves and unschedules a queued item only with the queue', () => {
    const queue = { scheduling: { times: ['18:30'] } }
    expect(offersOf(snapshot([queued], queue))).toMatchObject({ move: { ok: true, by: 'queue' }, unschedule: { ok: true } })
    expect(offersOf(snapshot([queued]))).toMatchObject({
      move: { ok: false, reason: 'Connect the queue in Settings to change it.' },
      unschedule: { ok: false, reason: 'Connect the queue in Settings to change it.' },
    })
    expect(offersOf(snapshot([published], queue))).toMatchObject({
      move: { ok: false, reason: 'It is already published: it stays where it is.' },
      unschedule: { ok: false, reason: 'It is already published: it stays in the queue.' },
      markPublished: { ok: true, by: 'queue' },
    })
    const failed = { ...queued, lastRound: { status: 'failed' as const, error: 'x', at: '2026-12-21T09:00:00Z' } }
    expect(offersOf(snapshot([failed], queue))).toMatchObject({ move: { ok: true, by: 'queue' }, unschedule: { ok: true } })
  })

  it('marks as published a rendered project post nothing published, or one published elsewhere', () => {
    const recording = { recording: true as const }
    expect(offersOf(snapshot([ready], recording))?.markPublished).toEqual({ ok: true, by: 'manual' })
    expect(offersOf(snapshot([{ ...published, queueItem: undefined, publishedElsewhere: true }], recording))?.markPublished).toEqual({ ok: true, by: 'detected' })
    expect(offersOf(snapshot([{ ...ready, unrendered: true }], recording))?.markPublished).toEqual({ ok: false, reason: 'Not rendered: render it in ReelForge.' })
    expect(offersOf(snapshot([queued], recording))?.markPublished).toEqual({ ok: false, reason: 'It is in the queue: the publisher records it.' })
    expect(offersOf(snapshot([{ ...base, offPlan: true }], recording))?.markPublished).toEqual({ ok: false, reason: 'No project post matches it.' })
    expect(offersOf(snapshot([{ ...ready, readiness: 'published' }], recording))?.markPublished).toEqual({ ok: false, reason: 'It is already recorded as published.' })
  })

  it('offers a local candidate the plan changes its folders allow', () => {
    const candidate: Candidate = { id: 'cloud', name: 'Cloud', origin: 'folder', cf: 'drafts/cloud', state: 'drafts' }
    const plan: PlanTargets = { posts: new Map(), pool: new Map([['cloud', { contentId: 'cloud', state: 'draft', delivery: { folder: folder(), name: 'cloud' } }]]) }
    const data = withOffers({ posts: [], planning: true, candidatePool: [candidate], candidates: [{ date: '2026-12-23', candidates: [candidate] }] }, { today, plan })
    expect(data.candidatePool?.[0].offers).toEqual({
      approve: { ok: true }, returnToDraft: { ok: false, reason: 'It is still a draft.' }, move: { ok: false, reason: 'This post has no movable delivery.' },
    })
    expect(data.candidates?.[0].candidates[0].offers).toEqual(data.candidatePool?.[0].offers)
  })
})

describe('the past-day rule', () => {
  it('refuses a day before today, and only that', () => {
    expect(dayRefusal('2026-12-20', today)).toBe(PAST_DAY_REFUSAL)
    expect(dayRefusal(today, today)).toBeUndefined()
    expect(dayRefusal('2026-12-22', today)).toBeUndefined()
  })
})
