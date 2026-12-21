import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { slotChecks } from '../server/publishing/scheduling/checks'
import { schedulingConfigFromEnv } from '../server/publishing/scheduling/config'
import { createScheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { calendarId } from '../shared/postIdentity'
import { parseManifest } from '../../publisher/src/manifest'
import { inQuietHours, pacingFromVars } from '../../publisher/src/pacing'
import { queueContractDir } from './queueContract'

/** Studio and the publisher read the same queue the same way: the skipped items, the free slots, the quiet hours. */
let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-queue-parity-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const invalidManifests = async () =>
  (await readdir(join(queueContractDir, 'examples/invalid'))).filter((name) => /^manifest-.*\.json$/.test(name)).sort()

/** What Studio's calendar skips in a manifest, or `refused` when it reads none of it. */
async function studioSkips(text: string): Promise<string[] | 'refused'> {
  const dir = join(root, 'queue')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'manifest.json'), text)
  try {
    const data = await readQueueCalendar({ dir })
    return (data.problems ?? []).flatMap((problem) => (problem.skippedItem ? [problem.skippedItem.problem] : []))
  } catch {
    return 'refused'
  }
}

/** What the publisher skips in a manifest, or `refused` when it publishes none of it. */
function publisherSkips(text: string): string[] | 'refused' {
  const read = parseManifest(text)
  return read.ok ? read.warnings.map((warning) => warning.replace(/^manifest\.json: item \d+ skipped, /, '')) : 'refused'
}

describe('the invalid manifests of the queue contract', () => {
  it('are skipped by Studio\'s calendar with the problems the publisher skips them with', async () => {
    const names = await invalidManifests()
    expect(names.length).toBeGreaterThan(0)
    let skipped = 0
    for (const name of names) {
      const text = await readFile(join(queueContractDir, 'examples/invalid', name), 'utf8')
      const studio = await studioSkips(text)
      expect({ name, skips: studio }).toEqual({ name, skips: publisherSkips(text) })
      if (studio !== 'refused') skipped += studio.length
    }
    expect(skipped).toBeGreaterThan(0)
  })
})

describe('an entry the publisher skips', () => {
  const at = '2027-03-05T12:30:00+01:00'
  // An empty caption: the publisher skips the entry, so it takes no slot.
  const skippedEntry = { id: 'empty-caption', kind: 'reel', at, name: 'Empty caption', caption: '', files: ['https://media.example.org/empty/reel.mp4'] }

  it('takes no slot: no "slot taken" and no spacing warning at the same moment, and the slot stays free', async () => {
    const contentDir = join(root, 'content')
    const rendersDir = join(root, 'renders')
    const queueDir = join(root, 'queue')
    await mkdir(join(contentDir, 'approved/2027-03-05-harbour-lights'), { recursive: true })
    await writeFile(join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ formats: ['reel'], caption: 'Harbour lights.' }))
    await mkdir(join(rendersDir, 'harbour-lights'), { recursive: true })
    await writeFile(join(rendersDir, 'harbour-lights/reel.mp4'), 'reel bytes')
    await mkdir(queueDir, { recursive: true })
    await writeFile(join(queueDir, 'manifest.json'), JSON.stringify({ version: 1, items: [skippedEntry] }))
    expect(publisherSkips(await readFile(join(queueDir, 'manifest.json'), 'utf8'))).toHaveLength(1)
    const scheduler = createScheduler({
      store: localQueueStore(queueDir),
      loadCalendar: createProfileCalendar({ project: { contentDir }, queue: { dir: queueDir } }).forScheduling,
      files: { contentDir, rendersDir },
      config: { times: ['12:30', '18:30'], spacingMinutes: 120, timeZone: 'Europe/Rome' },
      now: () => new Date('2027-03-01T10:00:00Z'),
    })
    const post = calendarId('approved/2027-03-05-harbour-lights', 'reel')

    expect(await scheduler.check(post, at)).toEqual({ problems: [], warnings: [] })
    expect(await scheduler.slots(post, '2027-03-05', 1)).toContain(at)
  })
})

describe('the quiet hours', () => {
  const cases = [
    { zone: 'Europe/Rome', at: '2027-03-05T23:30:00+01:00', quiet: true },
    { zone: 'Europe/Rome', at: '2027-03-05T07:30:00+01:00', quiet: false },
    // Without a time zone both read them in UTC: 22:30 and 06:30.
    { zone: undefined, at: '2027-03-05T23:30:00+01:00', quiet: false },
    { zone: undefined, at: '2027-03-05T07:30:00+01:00', quiet: true },
  ]

  it.each(cases)('of 23:00-07:00 in $zone at $at are the publisher\'s', ({ zone, at, quiet }) => {
    const config = schedulingConfigFromEnv({ STUDIO_QUIET_HOURS: '23:00-07:00', ...(zone && { STUDIO_TIMEZONE: zone }) })
    const studio = slotChecks({ cf: '', format: 'reel', published: false, at, rendered: [] }, [], config, new Date('2027-03-01T10:00:00Z'))
      .warnings.some((warning) => warning.startsWith('In the quiet hours'))
    const publisher = inQuietHours(pacingFromVars({ PUBLISH_QUIET_HOURS: '23:00-07:00', ...(zone && { PUBLISH_TIME_ZONE: zone }) }), new Date(at))

    expect({ studio, publisher }).toEqual({ studio: quiet, publisher: quiet })
  })
})
