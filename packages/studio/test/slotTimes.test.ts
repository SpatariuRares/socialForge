import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { composePublishing } from '../server/publishing/compose'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-slot-times-'))
  await mkdir(join(root, 'content/approved/seed'), { recursive: true })
  await writeFile(join(root, 'content/approved/seed/copy.json'), '{}')
})
afterEach(() => rm(root, { recursive: true, force: true }))

const calendarOf = async (env: NodeJS.ProcessEnv) => (await composePublishing({ STUDIO_CONTENT: join(root, 'content'), STUDIO_TIMEZONE: 'UTC', ...env }, root)).options.loadCalendar!()

describe('the default slot times of the calendar', () => {
  it('sends the configured times without a queue, so a planned post shows its default slot', async () => {
    const data = await calendarOf({ STUDIO_SCHEDULE_TIMES: '18:30,12:30' })
    expect(data.scheduling).toBeUndefined()
    expect(data.slotTimes).toEqual(['12:30', '18:30'])
  })

  it('sends none when no time is configured', async () => {
    expect((await calendarOf({})).slotTimes).toBeUndefined()
  })
})
