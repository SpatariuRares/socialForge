import { describe, expect, it } from 'vitest'
import { mediaFiles, scheduleChecks, suggestSlots, type QueuedMoment, type ScheduleCandidate } from '../server/publishing/scheduling/checks'
import type { SchedulingConfig } from '../server/publishing/scheduling/config'

const now = new Date('2027-03-01T10:00:00Z')
const config: SchedulingConfig = { times: [], spacingMinutes: 120 }

const candidate = (overrides: Partial<ScheduleCandidate> = {}): ScheduleCandidate => ({
  cf: 'approved/2027-03-05-harbour-lights',
  format: 'reel',
  readiness: 'approved',
  published: false,
  at: '2027-03-05T12:30:00Z',
  caption: 'Harbour lights at dusk.\n\n#harbour #example',
  rendered: ['caption.txt', 'reel.mp4'],
  ...overrides,
})

const queued = (overrides: Partial<QueuedMoment> = {}): QueuedMoment => ({
  id: '2027-03-04-old-mill-reel',
  cf: 'approved/old-mill',
  format: 'reel',
  at: '2027-03-04T12:30:00Z',
  published: false,
  ...overrides,
})

const check = (input: Partial<ScheduleCandidate> = {}, queue: QueuedMoment[] = [], options: Partial<SchedulingConfig> = {}) =>
  scheduleChecks(candidate(input), queue, { ...config, ...options }, now)

describe('scheduleChecks: problems', () => {
  it('finds nothing wrong with an approved, rendered reel on a free future slot', () => {
    expect(check()).toEqual({ problems: [], warnings: [] })
  })

  it('blocks a post that is not approved', () => {
    expect(check({ readiness: 'draft' }).problems).toEqual(['The post is not approved: its content is a draft.'])
    expect(check({ readiness: undefined }).problems).toEqual(['The post is not approved: no approved content folder matches it.'])
  })

  it('blocks a post already published in this format', () => {
    expect(check({ published: true }).problems).toEqual(['Already published as a reel.'])
  })

  it('blocks a post already queued in the same format, also when the queued item went out', () => {
    const same = queued({ id: 'q-1', cf: 'harbour-lights', at: '2027-03-06T12:30:00Z' })
    expect(check({}, [same]).problems).toEqual(['Already queued as a reel: item q-1.'])
    expect(check({}, [{ ...same, published: true }]).problems).toEqual(['Already published as a reel.'])
  })

  it('does not count the same post in another format as queued', () => {
    const carousel = queued({ id: 'q-2', cf: 'harbour-lights', format: 'carousel', at: '2027-03-05T18:30:00Z' })
    expect(check({}, [carousel]).problems).toEqual([])
  })

  it('blocks a missing rendered file', () => {
    expect(check({ rendered: ['caption.txt'] }).problems).toEqual(['A rendered file is missing: reel.mp4.'])
    expect(check({ format: 'image', rendered: [] }).problems).toEqual(['A rendered file is missing: image.jpg.'])
  })

  it('blocks slides that are not post-1 to post-N in order, or more than 10', () => {
    const carousel = (rendered: string[]) => check({ format: 'carousel', rendered }).problems
    expect(carousel(['post-1.jpg', 'post-2.jpg', 'post-3.jpg'])).toEqual([])
    expect(carousel([])).toEqual(['A rendered file is missing: no slides (post-1.jpg).'])
    expect(carousel(['post-1.jpg', 'post-3.jpg'])).toEqual(['The slides are not post-1 to post-N in order: found post-1, post-3.'])
    expect(carousel(['post-2.jpg', 'post-3.jpg'])).toEqual(['The slides are not post-1 to post-N in order: found post-2, post-3.'])
    const eleven = Array.from({ length: 11 }, (_, index) => `post-${index + 1}.jpg`)
    expect(carousel(eleven)).toEqual(['The slides are 11: at most 10.'])
  })

  it('refuses rendered files named in another case, on every system, and names the lower-case name to use', () => {
    expect(check({ format: 'carousel', rendered: ['POST-1.JPG', 'Post-2.jpg'] }).problems).toEqual([
      'A rendered file is missing: no slides (post-1.jpg).',
      'Rename POST-1.JPG to post-1.jpg, Post-2.jpg to post-2.jpg: Studio reads only lower-case file names.',
    ])
    expect(check({ rendered: ['caption.txt', 'Reel.MP4'] }).problems).toEqual([
      'A rendered file is missing: reel.mp4.',
      'Rename Reel.MP4 to reel.mp4: Studio reads only lower-case file names.',
    ])
  })

  it('accepts video slides in a carousel, but blocks a single video slide: one file goes out as an image', () => {
    const carousel = (rendered: string[]) => check({ format: 'carousel', rendered }).problems
    expect(carousel(['post-1.jpg', 'post-2.mp4'])).toEqual([])
    expect(carousel(['post-1.jpg'])).toEqual([])
    expect(carousel(['post-1.mp4'])).toEqual([
      'The only slide, post-1.mp4, is a video: a post with one file goes out as an image (.jpg). Add a slide, render it as post-1.jpg, or schedule the video as a reel.',
    ])
  })

  it('blocks an empty caption, one over 2,200 characters and one with more than 30 hashtags', () => {
    expect(check({ caption: '  \n' }).problems).toEqual(['The caption is empty.'])
    expect(check({ caption: undefined }).problems).toEqual(['The caption is empty.'])
    expect(check({ caption: 'é'.repeat(2200) }).problems).toEqual([])
    expect(check({ caption: 'a'.repeat(2201) }).problems).toEqual(['The caption has 2201 characters: at most 2200.'])
    const tags = (count: number) => Array.from({ length: count }, (_, index) => `#tag${index}`).join(' ')
    expect(check({ caption: tags(30) }).problems).toEqual([])
    expect(check({ caption: tags(31) }).problems).toEqual(['The caption has 31 hashtags: at most 30.'])
  })

  it('blocks a slot in the past, or now', () => {
    expect(check({ at: '2027-03-01T10:00:00Z' }).problems).toEqual(['The slot is in the past.'])
    expect(check({ at: '2027-03-01T09:00:00-02:00' }).problems).toEqual([])
  })

  it('blocks a slot another item takes, written in any offset', () => {
    const other = queued({ id: 'q-3', at: '2027-03-05T13:30:00+01:00' })
    expect(check({}, [other]).problems).toEqual(['The slot is taken by item q-3.'])
  })
})

describe('scheduleChecks: warnings', () => {
  it('warns about another item within the configured spacing, 2 hours by default', () => {
    const near = queued({ id: 'q-4', at: '2027-03-05T11:00:00Z' })
    expect(check({}, [near])).toEqual({ problems: [], warnings: ['Within 2 hours of item q-4 (2027-03-05T11:00:00Z).'] })
    expect(check({}, [queued({ at: '2027-03-05T10:30:00Z' })]).warnings).toEqual([])
    expect(check({}, [near], { spacingMinutes: 60 }).warnings).toEqual([])
    expect(check({}, [near], { spacingMinutes: 100 }).warnings).toEqual(['Within 100 minutes of item q-4 (2027-03-05T11:00:00Z).'])
  })

  it('warns about a slot in the configured quiet hours, read in the profile time zone as the publisher reads them', () => {
    const quietHours = { from: '22:00', to: '07:00' }
    const rome = { quietHours, timeZone: 'Europe/Rome' }
    // 23:15 and 06:59 in Rome, whatever offset the slot is written with.
    expect(check({ at: '2027-03-05T22:15:00Z' }, [], rome).warnings).toEqual(['In the quiet hours (22:00 to 07:00).'])
    expect(check({ at: '2027-03-05T06:59:00+01:00' }, [], rome).warnings).toEqual(['In the quiet hours (22:00 to 07:00).'])
    expect(check({ at: '2027-03-05T07:00:00+01:00' }, [], rome).warnings).toEqual([])
    // 06:30 written in UTC is 07:30 in Rome: the publisher publishes it.
    expect(check({ at: '2027-03-05T06:30:00Z' }, [], rome).warnings).toEqual([])
    expect(check({ at: '2027-03-05T13:00:00+01:00' }, [], { quietHours: { from: '12:00', to: '14:00' }, timeZone: 'Europe/Rome' }).warnings).toEqual([
      'In the quiet hours (12:00 to 14:00).',
    ])
    expect(check({ at: '2027-03-05T23:15:00+01:00' }, [], { timeZone: 'Europe/Rome' }).warnings).toEqual([])
  })

  it('reads the quiet hours in UTC when the profile has no time zone, as the publisher does by default', () => {
    const quietHours = { from: '22:00', to: '07:00' }
    // 07:30 in Rome is 06:30 UTC: inside the window.
    expect(check({ at: '2027-03-05T07:30:00+01:00' }, [], { quietHours }).warnings).toEqual(['In the quiet hours (22:00 to 07:00).'])
    expect(check({ at: '2027-03-05T08:00:00+01:00' }, [], { quietHours }).warnings).toEqual([])
  })

  it('sets no rule on the order of a reel and its own carousel, either way round', () => {
    const carousel = queued({ id: 'q-5', cf: 'harbour-lights', format: 'carousel', at: '2027-03-05T18:30:00Z' })
    expect(check({}, [carousel])).toEqual({ problems: [], warnings: [] })
    const reel = queued({ id: 'q-6', cf: 'harbour-lights', format: 'reel', at: '2027-03-05T08:00:00Z' })
    expect(check({ format: 'carousel', at: '2027-03-05T18:30:00Z', rendered: ['post-1.jpg'] }, [reel])).toEqual({ problems: [], warnings: [] })
  })
})

describe('mediaFiles', () => {
  it('lists the files of each format in publishing order, slides by their number', () => {
    expect(mediaFiles('reel', ['reel.mp4', 'post-1.jpg'])).toEqual(['reel.mp4'])
    expect(mediaFiles('image', ['image.jpg'])).toEqual(['image.jpg'])
    expect(mediaFiles('carousel', ['post-10.jpg', 'post-2.jpg', 'post-1.jpg', 'caption.txt', 'post-3.mp4', 'post-4.jpg', 'post-5.jpg', 'post-6.jpg', 'post-7.jpg', 'post-8.jpg', 'post-9.jpg'])).toEqual([
      'post-1.jpg', 'post-2.jpg', 'post-3.mp4', 'post-4.jpg', 'post-5.jpg', 'post-6.jpg', 'post-7.jpg', 'post-8.jpg', 'post-9.jpg', 'post-10.jpg',
    ])
  })
})

describe('suggestSlots', () => {
  it('suggests the configured times of the next days that are free, in the future and raise no warning', () => {
    const times = ['09:00', '12:30', '18:30']
    const queue = [queued({ id: 'q-7', at: '2027-03-02T12:30:00Z' }), queued({ id: 'q-8', at: '2027-03-03T17:30:00Z' })]
    const slots = suggestSlots(candidate(), queue, { ...config, times }, now, { from: '2027-03-01', days: 3, offset: () => 0 })
    expect(slots).toEqual([
      '2027-03-01T12:30:00Z',
      '2027-03-01T18:30:00Z',
      '2027-03-02T09:00:00Z',
      '2027-03-02T18:30:00Z',
      '2027-03-03T09:00:00Z',
      '2027-03-03T12:30:00Z',
    ])
  })

  it('writes each slot with the offset of its day', () => {
    const slots = suggestSlots(candidate(), [], { ...config, times: ['12:30'] }, now, { from: '2027-03-02', days: 1, offset: () => 60 })
    expect(slots).toEqual(['2027-03-02T12:30:00+01:00'])
  })

  it('suggests nothing without configured times', () => {
    expect(suggestSlots(candidate(), [], config, now, { from: '2027-03-02', days: 7 })).toEqual([])
  })
})
