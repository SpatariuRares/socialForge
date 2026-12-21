import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mergeCalendars } from '../server/publishing/calendar'
import { withCandidates } from '../server/publishing/candidates'
import { readProjectCalendar } from '../server/publishing/project'
import { withSignals } from '../server/publishing/signals'
import { withSameThemeSignal } from '../server/publishing/signals/sameTheme'
import { exampleContentDir } from './contract'
import { needsSymlinks } from './symlinks'
import { calendarId, queueCalendarId } from '../shared/postIdentity'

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
  it('shows a delivered series on a candidate without requiring a copy of the project', async () => {
    const options = project({
      'renders/fern/brief.md': brief('id = "fern"\nkind = "post"\nformats = ["carousel"]\nblocked_by = []\nstatus = "ready"'),
      'renders/fern/handoff.json': JSON.stringify({ series: 'Garden lab' }),
    })
    const load = withCandidates(exampleCalendar('2026-12-18', options.contentDir), { ...options, includePool: true })
    const { candidatePool } = await load()
    expect(candidatePool?.find(item => item.id === 'fern')?.series).toBe('Garden lab')
  })

  it('carries the series of an undated draft even when a brief supplies the formats', async () => {
    const options = project({
      'content/drafts/example-undated/copy.json': JSON.stringify({ series: '  Garden lab  ' }),
      'renders/example-undated/brief.md': brief('id = "example-undated"\nkind = "post"\nformats = ["carousel"]\nblocked_by = []\nstatus = "ready"'),
    })
    const load = withCandidates(exampleCalendar('2026-12-18', options.contentDir), { ...options, includePool: true })
    expect((await load()).candidatePool).toContainEqual(expect.objectContaining({
      id: 'example-undated', origin: 'brief', series: 'Garden lab',
    }))
  })

  it('lists the undated drafts of the project under every empty day', async () => {
    const load = withCandidates(exampleCalendar('2026-12-18'), { contentDir: exampleContentDir })

    const undated = {
      id: 'example-undated',
      name: 'Example without a date',
      origin: 'folder',
      cf: 'drafts/example-undated',
      state: 'drafts',
      hook: 'A draft with no date prefix and the page formats',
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
        hook: 'A draft with no date prefix and the page formats',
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

  it('lists the chosen posts of Batch plans that have no brief, after the briefs and before the plain drafts', async () => {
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

    const pool = (await load()).candidatePool!
    expect(pool.map(({ id, origin }) => `${origin}:${id}`)).toEqual([
      'folder:evergreen',
      'brief:emergency-fund',
      'plan:rent-or-buy',
      'folder:example-undated',
    ])
    expect(pool[2]).toEqual({
      id: 'rent-or-buy',
      name: 'Renting is not throwing money away',
      origin: 'plan',
      formats: ['reel', 'carousel'],
      hook: '"Here is the math."',
      plan: 'plans/2026-12-01.md',
    })
    expect(pool[0]).toMatchObject({ cf: 'approved/evergreen', state: 'approved', name: 'Evergreen tip' })
  })

  it('ranks by maturity: approved content, then ready briefs, then other briefs and plans, then drafts', async () => {
    const dirs = project({
      'content/approved/evergreen/copy.json': JSON.stringify({ name: 'Evergreen tip' }),
      'renders/emergency-fund/brief.md': brief(`id = "emergency-fund"\nkind = "post"\nblocked_by = []\nstatus = "ready"`),
      'renders/side-hustle/brief.md': brief(`id = "side-hustle"\nkind = "post"\nblocked_by = []\nstatus = "in-progress"`),
      'renders/plans/2026-12-01.md': '# Batch plan\n\n## Chosen\n\n### rent-or-buy\n\n- Formats: reel\n',
    })
    const load = withCandidates(exampleCalendar('2026-12-19', dirs.contentDir), dirs)

    const pool = (await load()).candidatePool!

    expect(pool.map(({ origin, id }) => `${origin}:${id}`)).toEqual([
      'folder:evergreen',
      'brief:emergency-fund',
      'brief:side-hustle',
      'plan:rent-or-buy',
      'folder:example-undated',
    ])
  })

  it('leaves out a candidate that another source already places on the calendar', async () => {
    const queued = { id: calendarId('drafts/example-undated', 'reel'), cf: 'drafts/example-undated', name: 'q', kind: 'reel', date: '2026-12-22', state: 'planned' } as const
    const load = withCandidates(
      withSignals(async () => ({ posts: [queued] }), { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }),
      { contentDir: exampleContentDir },
    )

    expect((await load()).candidates).toEqual([{ date: '2026-12-21', candidates: [] }])
  })

  it('leaves out a candidate that a source placed, even when another source has its date', async () => {
    // The queue names the folder `example-undated`; its publication.json date wins the merge.
    const recorded = { id: calendarId('published/2026-12-22-example-undated', 'reel'), cf: 'published/2026-12-22-example-undated', name: 'p', kind: 'reel', date: '2026-12-22', state: 'published', dateSource: 'publication' } as const
    const queued = { id: queueCalendarId('q1'), cf: 'example-undated', name: 'q', kind: 'reel', date: '2026-12-23', state: 'queued', dateSource: 'queue' } as const
    const merged = mergeCalendars([async () => ({ posts: [recorded] }), async () => ({ posts: [queued] })])
    const load = withCandidates(withSignals(merged, { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }), {
      contentDir: exampleContentDir,
    })

    expect((await load()).candidates).toEqual([{ date: '2026-12-21', candidates: [] }])
  })

  it('leaves out a draft whose <id> a scheduled folder YYYY-MM-DD-<id> already places', async () => {
    const scheduled = {
      id: calendarId('scheduled/reels/2026-12-22-example-undated', 'reel'),
      cf: 'scheduled/reels/2026-12-22-example-undated',
      name: 'example-undated',
      kind: 'reel',
      date: '2026-12-22',
      state: 'planned',
      dateSource: 'folder',
    } as const
    const load = withCandidates(
      withSignals(async () => ({ posts: [scheduled] }), { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }),
      { contentDir: exampleContentDir },
    )

    expect((await load()).candidates).toEqual([{ date: '2026-12-21', candidates: [] }])
  })

  it('leaves out an older version of a post whose newer version <id>-v<N> is on the calendar', async () => {
    const copy = (name: string) => JSON.stringify({ name })
    const dirs = project({
      'content/approved/seed-round/copy.json': copy('Seed round, first cut'),
      'content/drafts/budget-app-v2/copy.json': copy('Budget app, second cut'),
      'content/drafts/budget-app-v4/copy.json': copy('Budget app, fourth cut'),
      'content/drafts/seed-round-tips/copy.json': copy('Another post'),
    })
    const planned = (cf: string) => ({ id: calendarId(cf, 'reel'), cf, name: cf, kind: 'reel', date: '2026-12-22', state: 'planned', dateSource: 'folder' }) as const
    const posts = [planned('scheduled/reels/2026-12-22-seed-round-v2'), planned('scheduled/reels/2026-12-23-budget-app-v3')]
    const load = withCandidates(
      withSignals(async () => ({ posts: [...posts] }), { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }),
      dirs,
    )

    expect((await load()).candidatePool!.map(({ id }) => id)).toEqual(['budget-app-v4', 'example-undated', 'seed-round-tips'])
  })

  it('leaves out a candidate that an ideas note links together with a post on the calendar', async () => {
    const dirs = project({
      'content/drafts/rent-or-buy/copy.json': JSON.stringify({ name: 'Rent or buy' }),
      'content/drafts/renting-math/copy.json': JSON.stringify({ name: 'Renting math' }),
      'ideas/rent.md': '---\nthemes: [housing]\nposts: ["[[rent-or-buy]]", "[[renting-math]]"]\n---\n\nOne idea, two folders.\n',
    })
    const ideas = join(dirname(dirs.contentDir), 'ideas')
    const scheduled = { id: calendarId('scheduled/reels/2026-12-22-renting-math', 'reel'), cf: 'scheduled/reels/2026-12-22-renting-math', name: 'm', kind: 'reel', date: '2026-12-22', state: 'planned', dateSource: 'folder' } as const
    const load = withCandidates(
      withSignals(async () => ({ posts: [scheduled] }), { postsPerDay: 1, reelQuota: 2, today: () => '2026-12-21' }),
      { ...dirs, ideas },
    )

    expect((await load()).candidatePool!.map(({ id }) => id)).toEqual(['example-undated'])
  })

  it('gives each candidate its themes from the ideas source, leaving out the ignored ones', async () => {
    const dirs = project({
      'content/drafts/etf-basics/copy.json': JSON.stringify({ name: 'ETF basics' }),
      'ideas/etf.md': '---\nthemes: [Investing, my-page]\nposts: ["[[etf-basics]]"]\n---\n',
    })
    const ideas = join(dirname(dirs.contentDir), 'ideas')
    const load = withCandidates(exampleCalendar('2026-12-19', dirs.contentDir), { ...dirs, ideas, sameTheme: { days: 3, ignore: ['MY-PAGE'] } })

    const pool = (await load()).candidatePool!

    expect(pool.map(({ id, themes }) => ({ id, themes }))).toEqual([
      { id: 'etf-basics', themes: ['Investing'] },
      { id: 'example-undated', themes: undefined },
    ])
  })

  it('marks a candidate whose theme a post near the empty day has, and ranks it below its maturity peers that day', async () => {
    const dirs = project({
      'content/drafts/bond-ladder/copy.json': JSON.stringify({ name: 'Bond ladder' }),
      'content/drafts/savings-rule/copy.json': JSON.stringify({ name: 'The 50/30/20 rule' }),
      'content/approved/compound-interest/copy.json': JSON.stringify({ name: 'Compound interest' }),
      // One note per post: a note that links several posts makes them versions of one idea.
      'ideas/bond-ladder.md': '---\nthemes: [Investing]\nposts: ["[[bond-ladder]]"]\n---\n',
      'ideas/compound-interest.md': '---\nthemes: [Investing]\nposts: ["[[compound-interest]]"]\n---\n',
      'ideas/index-funds.md': '---\nthemes: [Investing]\nposts: ["[[index-funds]]"]\n---\n',
      'ideas/savings-rule.md': '---\nthemes: [Budgeting]\nposts: ["[[savings-rule]]"]\n---\n',
    })
    const ideas = join(dirname(dirs.contentDir), 'ideas')
    const scheduled = {
      id: calendarId('scheduled/reels/2026-12-23-index-funds', 'reel'),
      cf: 'scheduled/reels/2026-12-23-index-funds',
      name: 'Index funds',
      kind: 'reel',
      date: '2026-12-23',
      state: 'planned',
      dateSource: 'folder',
    } as const
    const signals = withSignals(async () => ({ posts: [scheduled] }), { postsPerDay: 1, reelQuota: 2, horizonDays: 4, today: () => '2026-12-21' })
    const themed = withSameThemeSignal(signals, { ideasFile: ideas, days: 2, today: () => '2026-12-21' })
    // Without the ideas source of the example, its draft has no theme.
    rmSync(join(dirs.contentDir, 'drafts/example-undated'), { recursive: true })
    const load = withCandidates(themed, { ...dirs, ideas, sameTheme: { days: 2 } })

    const calendar = await load()

    const conflict = [{ theme: 'Investing', post: scheduled.id, name: 'Index funds', date: '2026-12-23' }]
    // 22 and 24 Dec are one day from the reel on 23 Dec; 21 and 25 Dec are two days away, outside the window.
    expect(calendar.candidates!.map(({ date, candidates }) => `${date}: ${candidates.map(({ id, sameTheme }) => `${id}${sameTheme ? '!' : ''}`).join(' ')}`)).toEqual([
      '2026-12-21: compound-interest bond-ladder savings-rule',
      '2026-12-22: compound-interest! savings-rule bond-ladder!',
      '2026-12-24: compound-interest! savings-rule bond-ladder!',
      '2026-12-25: compound-interest bond-ladder savings-rule',
    ])
    expect(calendar.candidates![1].candidates[2].sameTheme).toEqual(conflict)
    expect(calendar.candidatePool!.map(({ id, sameTheme }) => ({ id, sameTheme }))).toEqual([
      { id: 'compound-interest', sameTheme: undefined },
      { id: 'bond-ladder', sameTheme: undefined },
      { id: 'savings-rule', sameTheme: undefined },
    ])
  })

  it('does not list a content folder without copy.json, and reports it in problems', async () => {
    const dirs = project({ 'content/approved/evergreen/copy.json': JSON.stringify({ name: 'Evergreen tip' }) })
    mkdirSync(join(dirs.contentDir, 'drafts/empty-idea'))
    const load = withCandidates(exampleCalendar('2026-12-21', dirs.contentDir), dirs)

    const calendar = await load()

    expect(calendar.candidatePool!.map(({ id }) => id)).toEqual(['evergreen', 'example-undated'])
    expect(calendar.problems).toEqual([{ source: 'candidates', path: 'drafts/empty-idea', message: 'no copy.json' }])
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

  it('reads the Post briefs of folders linked into the renders folder, and skips a broken link', async (context) => {
    needsSymlinks(context)
    const dirs = project({
      'out/drafts/emergency-fund/brief.md': brief(
        `id = "emergency-fund"\nkind = "post"\nformats = ["reel"]\nblocked_by = []\nstatus = "ready"`,
      ),
    })
    const root = dirname(dirs.contentDir)
    symlinkSync(join(root, 'out/drafts/emergency-fund'), join(dirs.rendersDir, 'emergency-fund'), 'dir')
    symlinkSync(join(root, 'out/drafts/gone'), join(dirs.rendersDir, 'gone'), 'dir')
    const load = withCandidates(exampleCalendar('2026-12-21', dirs.contentDir), dirs)

    const calendar = await load()

    expect(calendar.candidates![0].candidates.map(({ origin, id }) => `${origin}:${id}`)).toEqual([
      'brief:emergency-fund',
      'folder:example-undated',
    ])
    expect(calendar.problems).toEqual([])
  })

  it('reads a brief without status as ready, and warns about each brief it skips', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dirs = project({
      'renders/emergency-fund/brief.md': brief(`id = "emergency-fund"\nkind = "post"\nformats = ["reel"]`),
      'renders/odd-kind/brief.md': brief(`id = "odd-kind"\nkind = "story"\nstatus = "ready"`),
      'renders/no-header/brief.md': '# Just notes\n',
    })
    const load = withCandidates(exampleCalendar('2026-12-21', dirs.contentDir), dirs)

    const [day] = (await load()).candidates!

    expect(day.candidates[0]).toEqual({
      id: 'emergency-fund',
      name: 'emergency-fund',
      origin: 'brief',
      formats: ['reel'],
      briefStatus: 'ready',
      blockedBy: [],
    })
    expect(warn.mock.calls.map(([message]) => message)).toEqual([
      'Skipping no-header/brief.md: its +++ header cannot be read',
      'Skipping odd-kind/brief.md: kind "story" is not post or resource',
    ])
    warn.mockRestore()
  })

  it('gives a candidate the hook of its copy.json and the preview of its renders', async () => {
    const dirs = project({
      'content/approved/evergreen/copy.json': JSON.stringify({ name: 'Evergreen tip', hook: 'Nobody tells you this' }),
      'renders/evergreen/post-1.jpg': 'jpeg',
      'renders/example-undated/image.jpg': 'jpeg',
    })
    const load = withCandidates(exampleCalendar('2026-12-21', dirs.contentDir), dirs)

    const [day] = (await load()).candidates!

    expect(day.candidates).toEqual([
      expect.objectContaining({ id: 'evergreen', hook: 'Nobody tells you this', preview: '/api/preview?id=evergreen' }),
      expect.objectContaining({ id: 'example-undated', preview: '/api/preview?id=example-undated' }),
    ])
  })

  it('deals the ranked pool to the empty days, three each, and serves the whole pool once', async () => {
    const copy = (name: string) => JSON.stringify({ name })
    const dirs = project({
      'content/approved/alpha/copy.json': copy('Alpha'),
      'content/approved/bravo/copy.json': copy('Bravo'),
      'content/approved/charlie/copy.json': copy('Charlie'),
      'content/approved/delta/copy.json': copy('Delta'),
    })
    const load = withCandidates(exampleCalendar('2026-12-19', dirs.contentDir), dirs)

    const calendar = await load()

    expect(calendar.candidatePool!.map(({ id }) => id)).toEqual(['alpha', 'bravo', 'charlie', 'delta', 'example-undated'])
    expect(calendar.candidates!.map(({ date, candidates }) => `${date}: ${candidates.map(({ id }) => id).join(' ')}`)).toEqual([
      '2026-12-19: alpha bravo charlie',
      '2026-12-21: delta example-undated alpha',
    ])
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
