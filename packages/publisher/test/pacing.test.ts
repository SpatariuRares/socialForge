// Spacing and quiet hours: the Worker postpones what would go out too close to
// another publication or inside the quiet hours, and publishes it in a later
// round. Through the Worker as deployed, against the simulated Graph API.
import { describe, expect, it } from 'vitest'

import manifest from '../../../contracts/queue/examples/valid/manifest.json'
import { simulatedInstagram, type ProfileMedia } from './instagram'
import { memoryBucket, runCron } from './support'

const [REEL_ITEM, CAROUSEL_ITEM, IMAGE_ITEM] = manifest.items
const REEL = REEL_ITEM!.id
const CAROUSEL = CAROUSEL_ITEM!.id // due since 12 January
const IMAGE = IMAGE_ITEM!.id // due since 09:15Z on 14 January
const NOW = '2027-01-14T10:00:00Z'

const queue = (...items: (typeof manifest.items)[number][]) => ({ version: 1, items })
const reportOf = (store: ReturnType<typeof memoryBucket>, at: string) => store.json(`reports/${new Date(at).toISOString()}.json`)
const ids = (outcomes: { id: string }[]) => outcomes.map((outcome) => outcome.id)
/** Meta's timestamp form for an ISO instant. */
const metaTime = (at: string) => new Date(at).toISOString().replace(/\.\d{3}Z$/, '+0000')
const otherMedia = (timestamp: string): ProfileMedia => ({
  id: '17800000000000099',
  caption: 'Another post, published earlier.',
  media_product_type: 'FEED',
  timestamp,
  permalink: 'https://www.instagram.com/p/OTHER/',
})

/** A simulated Instagram whose publications carry the instant of the round that made them. */
function instagramAt(profile: ProfileMedia[] = []) {
  let now = NOW
  const instagram = simulatedInstagram({ profile, clock: () => metaTime(now) })
  return { instagram, at: (round: string) => (now = round) }
}

describe('spacing', () => {
  it('by default 120 minutes: one item per round, the next postponed with `spacing`, then published in a later round', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    const { instagram, at } = instagramAt()

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(ids(reportOf(store, NOW).published)).toEqual([CAROUSEL])
    expect(reportOf(store, NOW).postponed).toEqual([{ id: IMAGE, reason: 'spacing' }])

    at('2027-01-14T11:45:00Z')
    await runCron('2027-01-14T11:45:00Z', store.bucket, undefined, { fetch: instagram.fetch })
    expect(reportOf(store, '2027-01-14T11:45:00Z').postponed).toEqual([{ id: IMAGE, reason: 'spacing' }])

    at('2027-01-14T12:00:00Z')
    await runCron('2027-01-14T12:00:00Z', store.bucket, undefined, { fetch: instagram.fetch })
    expect(ids(reportOf(store, '2027-01-14T12:00:00Z').published)).toEqual([IMAGE])
    expect(instagram.published()).toHaveLength(2)
  })

  it('counts from the last publication on the profile, and nothing is created while it waits', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const { instagram } = instagramAt([otherMedia('2027-01-14T09:30:00+0000')])

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(reportOf(store, NOW).postponed).toEqual([{ id: IMAGE, reason: 'spacing' }])
    expect(instagram.created()).toEqual([])
  })

  it('is set in minutes with PUBLISH_SPACING_MINUTES; 0 turns it off', async () => {
    const twenty = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    await runCron(NOW, twenty.bucket, undefined, {
      fetch: instagramAt([otherMedia('2027-01-14T09:30:00+0000')]).instagram.fetch,
      vars: { PUBLISH_SPACING_MINUTES: '20' },
    })
    expect(ids(reportOf(twenty, NOW).published)).toEqual([IMAGE])

    const off = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })
    await runCron(NOW, off.bucket, undefined, { fetch: instagramAt().instagram.fetch, vars: { PUBLISH_SPACING_MINUTES: '0' } })
    expect(ids(reportOf(off, NOW).published)).toEqual([CAROUSEL, IMAGE])
  })

  it('never hides an item already on the profile: the duplicate guard comes first', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const { instagram } = instagramAt([{ ...otherMedia('2027-01-14T09:30:00+0000'), caption: IMAGE_ITEM!.caption }])

    await runCron(NOW, store.bucket, undefined, { fetch: instagram.fetch })

    expect(ids(reportOf(store, NOW).already)).toEqual([IMAGE])
    expect(reportOf(store, NOW).postponed).toEqual([])
  })
})

describe('quiet hours', () => {
  const QUIET = { PUBLISH_QUIET_HOURS: '22:00-07:00', PUBLISH_TIME_ZONE: 'Europe/Rome' }

  it('are off by default', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    await runCron('2027-01-15T03:00:00Z', store.bucket, undefined, { fetch: instagramAt().instagram.fetch })
    expect(ids(reportOf(store, '2027-01-15T03:00:00Z').published)).toEqual([IMAGE])
  })

  it('postpone an item with `quiet-hours`, in the configured time zone, and it is published once they end', async () => {
    const store = memoryBucket({ 'manifest.json': queue(IMAGE_ITEM!) })
    const { instagram } = instagramAt()

    // 06:45 in Rome.
    await runCron('2027-01-15T05:45:00Z', store.bucket, undefined, { fetch: instagram.fetch, vars: QUIET })
    expect(reportOf(store, '2027-01-15T05:45:00Z').postponed).toEqual([{ id: IMAGE, reason: 'quiet-hours' }])
    expect(instagram.created()).toEqual([])

    // 07:00 in Rome.
    await runCron('2027-01-15T06:00:00Z', store.bucket, undefined, { fetch: instagram.fetch, vars: QUIET })
    expect(ids(reportOf(store, '2027-01-15T06:00:00Z').published)).toEqual([IMAGE])
  })

  it('let a reel container be created and processed, but not published', async () => {
    const store = memoryBucket({ 'manifest.json': queue(REEL_ITEM!) })
    const { instagram } = instagramAt()

    await runCron('2027-01-14T21:30:00Z', store.bucket, undefined, { fetch: instagram.fetch, vars: QUIET })
    expect(reportOf(store, '2027-01-14T21:30:00Z').postponed).toEqual([{ id: REEL, reason: 'processing' }])

    // FINISHED at 22:45 in Rome: it waits, and its container stays listed.
    await runCron('2027-01-14T21:45:00Z', store.bucket, undefined, { fetch: instagram.fetch, vars: QUIET })
    expect(reportOf(store, '2027-01-14T21:45:00Z').postponed).toEqual([{ id: REEL, reason: 'quiet-hours' }])
    expect(instagram.published()).toEqual([])
    expect(Object.keys(store.json('containers.json').items)).toEqual([REEL])
  })
})

describe('pacing vars', () => {
  it('that cannot be read give a warning and their defaults', async () => {
    const store = memoryBucket({ 'manifest.json': queue(CAROUSEL_ITEM!, IMAGE_ITEM!) })

    await runCron(NOW, store.bucket, undefined, {
      fetch: instagramAt().instagram.fetch,
      vars: { PUBLISH_SPACING_MINUTES: 'two hours', PUBLISH_QUIET_HOURS: '22-7', PUBLISH_TIME_ZONE: 'Mars/Olympus' },
    })

    const report = reportOf(store, NOW)
    expect(ids(report.published)).toEqual([CAROUSEL])
    expect(report.postponed).toEqual([{ id: IMAGE, reason: 'spacing' }])
    expect(report.warnings).toEqual([
      'PUBLISH_SPACING_MINUTES: "two hours" is not a whole number of minutes, 120 used',
      'PUBLISH_TIME_ZONE: "Mars/Olympus" is not a time zone, UTC used',
      'PUBLISH_QUIET_HOURS: "22-7" is not HH:MM-HH:MM with two different times, no quiet hours used',
    ])
  })
})
