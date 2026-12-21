import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProfileCalendar } from '../server/publishing/profileCalendar'
import { calendarId } from '../shared/postIdentity'

/**
 * The render check reads what the details step found (`unrendered`) and the
 * horizon of the signals: it is tested through the profile calendar, in
 * production order.
 */
let scratch: string
const path = (...parts: string[]) => join(scratch, ...parts)

/** A planned carousel folder, with a rendered slide or none. */
async function carousel(name: string, rendered: boolean) {
  await mkdir(path('scheduled', name), { recursive: true })
  if (rendered) await writeFile(path('scheduled', name, 'post-1.jpg'), 'slide')
}

const notRendered = async () => {
  const calendar = createProfileCalendar({
    datedFolders: [{ label: 'scheduled', dir: path('scheduled'), kind: 'carousel' }],
    signals: { postsPerDay: 1, reelQuota: 2, horizonDays: 14 },
    today: () => '2026-12-20',
  })
  return ((await calendar.forDisplay()).attention ?? []).filter((item) => item.kind === 'not-rendered')
}

beforeEach(async () => {
  scratch = await mkdtemp(join(tmpdir(), 'studio-render-check-'))
})
afterEach(() => rm(scratch, { recursive: true, force: true }))

describe('the render check', () => {
  // The horizon of the signals reaches the last planned post, so every post not rendered from today on is listed.
  it('lists the posts not rendered from today to the end of the horizon in Needs attention', async () => {
    await carousel('2026-12-10-past', false)
    await carousel('2026-12-20-rendered', true)
    await carousel('2026-12-27-bare', false)
    await carousel('2027-02-01-later', false)

    expect(await notRendered()).toEqual([
      { kind: 'not-rendered', post: calendarId('scheduled/2026-12-27-bare', 'carousel'), date: '2026-12-27', message: 'render it in ReelForge' },
      { kind: 'not-rendered', post: calendarId('scheduled/2027-02-01-later', 'carousel'), date: '2027-02-01', message: 'render it in ReelForge' },
    ])
  })

  it('lists nothing when every post of the horizon is rendered', async () => {
    await carousel('2026-12-20-rendered', true)

    expect(await notRendered()).toEqual([])
  })
})
