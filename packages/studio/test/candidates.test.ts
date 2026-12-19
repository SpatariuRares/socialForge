import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { mergeCalendars } from '../server/calendar'
import { withCandidates } from '../server/candidates'
import { readProjectCalendar } from '../server/project'
import { withSignals } from '../server/signals'
import { exampleContentDir } from './contract'

const exampleCalendar = (today: string, contentDir = exampleContentDir) =>
  withSignals(() => readProjectCalendar({ contentDir }), {
    postsPerDay: 1,
    reelQuota: 2,
    today: () => today,
  })

const scratch: string[] = []
afterEach(() => {
  for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A copy of the example content and an empty renders folder, outside the worktree. */
function project(files: Record<string, string> = {}): { contentDir: string; rendersDir: string } {
  const root = mkdtempSync(join(tmpdir(), 'studio-candidates-'))
  scratch.push(root)
  const contentDir = join(root, 'content')
  const rendersDir = join(root, 'renders')
  cpSync(exampleContentDir, contentDir, { recursive: true })
  mkdirSync(rendersDir)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return { contentDir, rendersDir }
}

/** Every path under a folder with its bytes, size and modification time. */
function snapshot(dir: string): Record<string, string> {
  const tree: Record<string, string> = {}
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    const path = join(entry.parentPath, entry.name)
    const stats = statSync(path)
    tree[path.slice(dir.length)] = entry.isFile()
      ? `${stats.mtimeMs}:${readFileSync(path).toString('base64')}`
      : `dir:${stats.mtimeMs}`
  }
  return tree
}

const brief = (header: string, body = '') => `+++\n${header.trim()}\n+++\n\n${body}`

describe('withCandidates', () => {
  it('lists the undated drafts of the project under every empty day', async () => {
    const load = withCandidates(exampleCalendar('2026-12-18'), { contentDir: exampleContentDir })

    const undated = {
      id: 'example-undated',
      name: 'Example without a date',
      origin: 'folder',
      cf: 'drafts/example-undated',
      state: 'drafts',
    }
    expect((await load()).candidates).toEqual([
      { date: '2026-12-18', candidates: [undated] },
      { date: '2026-12-19', candidates: [undated] },
      { date: '2026-12-21', candidates: [undated] },
    ])
  })

  it('prefers the Post briefs of ReelForge, ready ones first, and skips resources and done briefs', async () => {
    const dirs = project({
      'renders/rent-or-buy/brief.md': brief(
        `id = "rent-or-buy"
kind = "post"
type = "explainer"
formats = ["reel", "carousel"]
blocked_by = ["winter-outfit"]
status = "ready"
plan = "plans/2026-12-01.md"`,
        '## Angle\n\nRenting is not throwing money away\n\n## Hook\n\n"Here is the math."\n\n## Model\n\nexplainer\n',
      ),
      'renders/winter-outfit/brief.md': brief(`id = "winter-outfit"\nkind = "resource"\nblocked_by = []\nstatus = "ready"`),
      'renders/emergency-fund/brief.md': brief(
        `id = "emergency-fund"\nkind = "post"\ntype = "explainer"\nformats = ["reel"]\nblocked_by = []\nstatus = "ready"\nplan = ""`,
        '## Angle\n\nThree months is a rule of thumb\n',
      ),
      'renders/example-undated/brief.md': brief(
        `id = "example-undated"\nkind = "post"\ntype = "explainer"\nformats = ["image"]\nblocked_by = []\nstatus = "in-progress"\nplan = ""`,
      ),
      'renders/side-hustle/brief.md': brief(`id = "side-hustle"\nkind = "post"\nformats = ["reel"]\nblocked_by = []\nstatus = "done"\nplan = ""`),
    })
    const load = withCandidates(exampleCalendar('2026-12-19', dirs.contentDir), dirs)

    const pool = [
      { id: 'emergency-fund', name: 'Three months is a rule of thumb', origin: 'brief', formats: ['reel'], briefStatus: 'ready', blockedBy: [] },
      {
        id: 'example-undated',
        name: 'Example without a date',
        origin: 'brief',
        cf: 'drafts/example-undated',
        state: 'drafts',
        formats: ['image'],
        briefStatus: 'in-progress',
        blockedBy: [],
      },
      {
        id: 'rent-or-buy',
        name: 'Renting is not throwing money away',
        origin: 'brief',
        formats: ['reel', 'carousel'],
        hook: '"Here is the math."',
        briefStatus: 'ready',
        blockedBy: ['winter-outfit'],
        plan: 'plans/2026-12-01.md',
      },
    ]
    expect((await load()).candidates).toEqual([
      { date: '2026-12-19', candidates: pool },
      { date: '2026-12-21', candidates: pool },
    ])
  })

  it('lists the chosen posts of Batch plans that have no brief, after the briefs and before the plain folders', async () => {
    const plan = `# Batch plan 2026-12-01

Asked: 3 posts. Language: en.

## Chosen

### rent-or-buy

- Type: explainer
- Formats: reel, carousel
- Angle: Renting is not throwing money away
- Hook: "Here is the math."
- Needs: none

### emergency-fund

- Type: explainer
- Formats: reel
- Angle: Three months is a rule of thumb
- Hook: "Says who?"

### 2026-12-20-example-image

- Formats: image
- Angle: Already published

## Shared resources

None.

## Discarded

- side-hustle · explainer · reel · Taxes · "Hook": too close to a recent post
`
    const dirs = project({
      'renders/plans/2026-12-01.md': plan,
      'renders/emergency-fund/brief.md': brief(
        `id = "emergency-fund"\nkind = "post"\nformats = ["reel"]\nblocked_by = []\nstatus = "ready"\nplan = "plans/2026-12-01.md"`,
      ),
      'content/approved/evergreen/copy.json': JSON.stringify({ name: 'Evergreen tip' }),
    })
    const load = withCandidates(exampleCalendar('2026-12-19', dirs.contentDir), dirs)

    const [day] = (await load()).candidates!
    expect(day.candidates.map(({ id, origin }) => `${origin}:${id}`)).toEqual([
      'brief:emergency-fund',
      'plan:rent-or-buy',
      'folder:evergreen',
      'folder:example-undated',
    ])
    expect(day.candidates[1]).toEqual({
      id: 'rent-or-buy',
      name: 'Renting is not throwing money away',
      origin: 'plan',
      formats: ['reel', 'carousel'],
      hook: '"Here is the math."',
      plan: 'plans/2026-12-01.md',
    })
    expect(day.candidates[2]).toMatchObject({ cf: 'approved/evergreen', state: 'approved', name: 'Evergreen tip' })
  })

  it('leaves out a candidate that another source already places on the calendar', async () => {
    const queued = { id: 'drafts/example-undated#reel', cf: 'drafts/example-undated', name: 'q', kind: 'reel', date: '2026-12-22', state: 'planned' } as const
    const load = withCandidates(
      withSignals(async () => ({ posts: [queued] }), { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }),
      { contentDir: exampleContentDir },
    )

    expect((await load()).candidates).toEqual([{ date: '2026-12-21', candidates: [] }])
  })

  it('leaves out a candidate that a source placed, even when another source has its date', async () => {
    // The queue names the folder `example-undated`; its publication.json date wins the merge.
    const recorded = { id: 'published/2026-12-22-example-undated#reel', cf: 'published/2026-12-22-example-undated', name: 'p', kind: 'reel', date: '2026-12-22', state: 'published', dateSource: 'publication' } as const
    const queued = { id: 'queue#q1', cf: 'example-undated', name: 'q', kind: 'reel', date: '2026-12-23', state: 'queued', dateSource: 'queue' } as const
    const merged = mergeCalendars([async () => ({ posts: [recorded] }), async () => ({ posts: [queued] })])
    const load = withCandidates(withSignals(merged, { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }), {
      contentDir: exampleContentDir,
    })

    expect((await load()).candidates).toEqual([{ date: '2026-12-21', candidates: [] }])
  })

  it('lists only truly undated folders: a dated or malformed prefix is not a candidate', async () => {
    const dirs = project({
      'content/drafts/2026-13-40-bad/copy.json': JSON.stringify({ name: 'Bad prefix', formats: ['reel'] }),
    })
    const load = withCandidates(exampleCalendar('2026-12-21', dirs.contentDir), dirs)

    const calendar = await load()

    expect(calendar.candidates).toEqual([
      { date: '2026-12-21', candidates: [expect.objectContaining({ id: 'example-undated' })] },
    ])
    expect(calendar.problems).toEqual([{ source: 'project', path: 'drafts/2026-13-40-bad', message: '2026-13-40 is not a valid date' }])
  })

  it('lists nothing when there is no empty day', async () => {
    const load = withCandidates(exampleCalendar('2026-12-25'), { contentDir: exampleContentDir })

    expect((await load()).candidates).toEqual([])
  })

  it('leaves the content and renders folders byte-identical', async () => {
    const dirs = project({
      'renders/plans/2026-12-01.md': '# Batch plan\n\n## Chosen\n\n### rent-or-buy\n\n- Formats: reel\n',
      'renders/emergency-fund/brief.md': brief(`id = "emergency-fund"\nkind = "post"\nblocked_by = []\nstatus = "ready"`),
    })
    const root = dirname(dirs.contentDir)
    const before = snapshot(root)

    const load = withCandidates(exampleCalendar('2026-12-19', dirs.contentDir), dirs)
    expect((await load()).candidates![0].candidates).toHaveLength(3)

    expect(snapshot(root)).toEqual(before)
  })
})
