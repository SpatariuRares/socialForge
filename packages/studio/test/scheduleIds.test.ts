// A new queue item never takes an id the queue already holds, in the manifest
// or in published.json: the publisher would take it for published and skip it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mergeCalendars } from '../server/publishing/calendar'
import { withReadiness } from '../server/publishing/attention'
import { readProjectCalendar } from '../server/publishing/project'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { createScheduler, type Scheduler } from '../server/publishing/scheduling'
import { localQueueStore } from '../server/publishing/scheduling/localStore'

let root: string
let queueDir: string
let scheduler: Scheduler
const carousel = 'approved/2027-03-05-harbour-lights#carousel'
const ID = '2027-03-05-harbour-lights-carousel'

async function write(path: string, content: string) {
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content)
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-ids-'))
  const contentDir = join(root, 'content')
  const rendersDir = join(root, 'renders')
  queueDir = join(root, 'queue')
  await write(join(contentDir, 'approved/2027-03-05-harbour-lights/copy.json'), JSON.stringify({ name: 'Harbour lights', formats: ['carousel'], caption: 'Lights.' }))
  await write(join(rendersDir, 'harbour-lights/post-1.jpg'), 'slide one')
  await write(join(rendersDir, 'harbour-lights/post-2.jpg'), 'slide two')
  await write(join(queueDir, 'manifest.json'), '{ "version": 1, "items": [] }\n')
  const project = { contentDir }
  scheduler = createScheduler({
    store: localQueueStore(queueDir),
    loadCalendar: withReadiness(mergeCalendars([() => readProjectCalendar(project), () => readQueueCalendar({ dir: queueDir })]), project),
    files: { contentDir, rendersDir },
    config: { times: ['12:30', '18:30'], spacingMinutes: 120, mediaRoots: [] },
    now: () => new Date('2027-03-01T10:00:00Z'),
  })
})

afterEach(() => rm(root, { recursive: true, force: true }))

const ids = async () => (JSON.parse(await readFile(join(queueDir, 'manifest.json'), 'utf8')).items as { id: string }[]).map((item) => item.id)

describe('the id of a new queue item', () => {
  it('is the date, the post and the format', async () => {
    await scheduler.schedule(carousel, '2027-03-05T18:30:00+01:00')

    expect(await ids()).toEqual([ID])
  })

  it('takes a suffix when published.json already records that id, so the post can be published again', async () => {
    await write(join(queueDir, 'published.json'), JSON.stringify({ version: 1, items: { [ID]: { media: '1' }, [`${ID}-2`]: { media: '2' } } }))

    const outcome = await scheduler.schedule(carousel, '2027-03-05T18:30:00+01:00')

    expect(outcome).toMatchObject({ status: 'scheduled', item: { id: `${ID}-3` } })
    expect(await ids()).toEqual([`${ID}-3`])
  })

  it('takes a suffix when the manifest already holds that id', async () => {
    const taken = { id: ID, kind: 'reel', at: '2027-04-01T12:30:00+02:00', name: 'Other', cf: null, caption: 'Other.', files: ['https://m.example/r.mp4'], keys: ['q/r.mp4'] }
    await write(join(queueDir, 'manifest.json'), JSON.stringify({ version: 1, items: [taken] }))

    const outcome = await scheduler.schedule(carousel, '2027-03-05T18:30:00+01:00')

    expect(outcome).toMatchObject({ status: 'scheduled', item: { id: `${ID}-2` } })
    expect(await ids()).toEqual([ID, `${ID}-2`])
  })
})
