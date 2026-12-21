// An item the publisher skips (contracts/queue/manifest.ts, `itemProblem`) is
// never shown as Queued: Studio reads the manifest with the same rules and
// lists the item in Needs attention, with the publisher's reason.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readQueueCalendar } from '../server/publishing/sources/queue'
import { withAttention } from '../server/publishing/attention'

let queueDir: string

beforeEach(async () => {
  queueDir = await mkdtemp(join(tmpdir(), 'studio-skipped-'))
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(async () => {
  await rm(queueDir, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const FILE = 'https://media.example.org/q/5b1e9c0d2a7f4e3c8d6b0a1f2e3d4c5b/corner-bakery-reel.mp4'
const KEY = 'q/5b1e9c0d2a7f4e3c8d6b0a1f2e3d4c5b/corner-bakery-reel.mp4'
const reel = (id: string, overrides: Record<string, unknown> = {}) => ({
  id, kind: 'reel', at: '2027-01-12T12:30:00+01:00', name: id, cf: id, caption: 'Bread before sunrise.', files: [FILE], keys: [KEY], ...overrides,
})

async function calendar(items: unknown[]) {
  await writeFile(join(queueDir, 'manifest.json'), JSON.stringify({ version: 1, items }))
  return withAttention(() => readQueueCalendar({ dir: queueDir }), { today: () => '2027-01-10' })()
}

describe('a queue item the publisher would skip', () => {
  it('is not on the calendar as Queued, and needs attention with the reason', async () => {
    const data = await calendar([
      reel('fine'),
      reel('no-caption', { caption: '' }),
      reel('long-caption', { caption: 'a'.repeat(2201) }),
      reel('two-files', { files: [FILE, FILE], keys: [KEY, KEY] }),
      reel('no-keys', { keys: [] }),
    ])

    expect(data.posts.map((post) => [post.queueItem, post.state])).toEqual([['fine', 'queued']])
    expect(data.problems ?? []).toEqual([])
    expect(data.attention?.filter((item) => item.kind === 'queue-skipped')).toEqual([
      { kind: 'queue-skipped', date: '2027-01-12', path: join(queueDir, 'manifest.json'), message: skipped('no-caption', 'caption is empty or longer than 2,200 characters') },
      { kind: 'queue-skipped', date: '2027-01-12', path: join(queueDir, 'manifest.json'), message: skipped('long-caption', 'caption is empty or longer than 2,200 characters') },
      { kind: 'queue-skipped', date: '2027-01-12', path: join(queueDir, 'manifest.json'), message: skipped('two-files', 'files is not a list of 1 to 1 URLs') },
      { kind: 'queue-skipped', date: '2027-01-12', path: join(queueDir, 'manifest.json'), message: skipped('no-keys', 'keys is not a list of 1 to 1 keys') },
    ])
  })

  it('has no date in Needs attention when its `at` cannot be read', async () => {
    const data = await calendar([reel('no-offset', { at: '2027-01-12T12:30:00' })])

    expect(data.attention?.filter((item) => item.kind === 'queue-skipped')).toEqual([
      { kind: 'queue-skipped', path: join(queueDir, 'manifest.json'), message: skipped('no-offset', '`at` is not a moment with its offset') },
    ])
  })
})

const skipped = (id: string, reason: string) =>
  `queue item ${id} is skipped by the publisher every round: ${reason}. Publish the post again from Studio; the skipped entry can then be removed from manifest.json by hand`
