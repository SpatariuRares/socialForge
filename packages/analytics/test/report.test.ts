import { describe, expect, test } from 'vitest'
import { join } from 'node:path'
import { COLUMNS, handoff, page, run, write } from './support.ts'

describe('forge-analytics report', () => {
  test('a page with no insights prints only the header, and an empty versioned JSON', () => {
    const { content } = page()
    expect(run('report', `--content=${content}`)).toEqual({ out: COLUMNS.join('\t') + '\n', err: '', code: 0 })
    const json = run('report', '--json', `--content=${content}`)
    expect(json.code).toBe(0)
    expect(JSON.parse(json.out)).toEqual({ schema_version: 1, checkpoint: null, rows: [] })
  })
})

const VESTING = { model: 'explainer', hook: 'How does vesting work? Three facts.', outfit: 'base', slides: ['cover', 'point', 'point', 'closing'] }

describe('the latest reading of each kind, joined with the Handoff', () => {
  test('a state folder post is reported per kind, newest first, with derived rates and skipping empty readings', () => {
    const { content, renders } = page()
    write(join(content, 'published', 'post-01', 'insights.json'), {
      reel: {
        id: '17900000001',
        permalink: 'https://www.instagram.com/reel/C001/',
        published: '2026-11-20T18:15:00+01:00',
        readings: {
          '2': { at: '2026-11-22T18:15:00+00:00', age_days: 2.0, metrics: { views: 400, reach: 300, saved: 12, shares: 3 } },
          '7': { at: '2026-11-27T18:15:00+00:00', age_days: 7.0, metrics: { views: 900, reach: 700, saved: 35, shares: 14 } },
          '28': {
            at: '2026-12-18T18:15:00+00:00',
            age_days: 28.0,
            metrics: {
              views: 1500, reach: 1200, likes: 80, comments: 5, saved: 42, shares: 18, total_interactions: 145,
              ig_reels_avg_watch_time: 11400, reels_skip_rate: 38.2, follows: 9, profile_visits: 24,
            },
          },
        },
      },
      post: {
        id: '17900000002',
        published: '2026-11-21T09:05:00+01:00',
        readings: {
          '2': { metrics: { views: 300, reach: 250, saved: 10, shares: 5 } },
          '7': {
            metrics: {
              views: 800, reach: 640, saved: 32, shares: 16, total_interactions: 95,
              ig_reels_avg_watch_time: null, follows: null, profile_visits: 11,
            },
          },
        },
      },
      pending: { id: '17900000003', readings: {} },
    })
    write(join(renders, 'post-01', 'handoff.json'), handoff('post-01', VESTING))

    const { out, err, code } = run('report', `--content=${content}`, `--renders=${renders}`)
    expect({ err, code }).toEqual({ err: '', code: 0 })
    const lines = out.replace(/\n$/, '').split('\n')
    expect(lines[0]).toBe(COLUMNS.join('\t'))
    expect(lines.slice(1).map((line) => line.split('\t'))).toEqual([
      ['post-01', 'post', 'explainer', '2026-11-21', 'Sat', '09:05', '7', 'How does vesting work? Three facts.', 'base',
        'cover-point-point-closing', '800', '640', '32', '16', '95', '5.0', '2.5', '', '', '', '11', '', ''],
      ['post-01', 'reel', 'explainer', '2026-11-20', 'Fri', '18:15', '28', 'How does vesting work? Three facts.', 'base',
        'cover-point-point-closing', '1500', '1200', '42', '18', '145', '3.5', '1.5', '11.4', '38.2', '9', '24', '', ''],
    ])
  })
})

describe('the checkpoint', () => {
  test('a given day reports only the entries that recorded it, and the JSON carries the checkpoint', () => {
    const { content, renders } = page()
    write(join(content, 'published', 'post-01', 'insights.json'), {
      reel: {
        published: '2026-11-20T18:15:00+01:00',
        readings: {
          '2': { metrics: { views: 400, reach: 300, saved: 12, shares: 6 } },
          '7': { metrics: { views: 950, reach: 750, saved: 30, shares: 15, total_interactions: 110, ig_reels_avg_watch_time: 10200, reels_skip_rate: 41.5, follows: 4, profile_visits: 13 } },
        },
      },
    })
    write(join(content, 'published', 'post-02', 'insights.json'), {
      post: { published: '2026-11-22T10:00:00+01:00', readings: { '2': { metrics: { views: 500, reach: 400, saved: 20, shares: 8, total_interactions: 65 } } } },
    })
    write(join(renders, 'post-01', 'handoff.json'), handoff('post-01', { ...VESTING, outfit: 'linen' }))
    write(join(renders, 'post-02', 'handoff.json'), handoff('post-02', VESTING))

    const seven = run('report', '7', `--content=${content}`, `--renders=${renders}`)
    expect(seven.code).toBe(0)
    expect(seven.out.replace(/\n$/, '').split('\n').slice(1).map((line) => line.split('\t'))).toEqual([
      ['post-01', 'reel', 'explainer', '2026-11-20', 'Fri', '18:15', '7', 'How does vesting work? Three facts.', 'linen',
        'cover-point-point-closing', '950', '750', '30', '15', '110', '4.0', '2.0', '10.2', '41.5', '4', '13', '', ''],
    ])

    const two = run('report', '2', '--json', `--content=${content}`, `--renders=${renders}`)
    expect(two.code).toBe(0)
    const common = { model: 'explainer', published: '', hook: 'How does vesting work? Three facts.', slides: 'cover-point-point-closing', avg_watch_s: null, skip_pct: null, follows: null, profile_visits: null, reader_score: null, reader_below: null }
    expect(JSON.parse(two.out)).toEqual({
      schema_version: 1,
      checkpoint: 2,
      rows: [
        { ...common, post: 'post-02', kind: 'post', published: '2026-11-22', weekday: 'Sun', hour: '10:00', reading: 2, outfit: 'base', views: 500, reach: 400, saved: 20, shares: 8, interactions: 65, saved_pct: 5.0, shares_pct: 2.0 },
        { ...common, post: 'post-01', kind: 'reel', published: '2026-11-20', weekday: 'Fri', hour: '18:15', reading: 2, outfit: 'linen', views: 400, reach: 300, saved: 12, shares: 6, interactions: null, saved_pct: 4.0, shares_pct: 2.0 },
      ],
    })
  })

  test('the JSON keys of every row are the 23 columns, in order', () => {
    const { content, renders } = page()
    write(join(content, 'p', 'insights.json'), { post: { published: '2026-11-22T10:00:00Z', readings: { '2': { metrics: {} } } } })
    write(join(renders, 'p', 'handoff.json'), handoff('p', VESTING))
    const [row] = JSON.parse(run('report', '--json', `--content=${content}`, `--renders=${renders}`).out).rows
    expect(Object.keys(row)).toEqual(COLUMNS)
  })
})

describe('time and order', () => {
  test('published, weekday and hour follow each entry\'s own offset; rows are newest first, ties by post then kind', () => {
    const { content, renders } = page()
    const posts: [string, object][] = [
      ['rome', { post: { published: '2026-11-20T22:45:00+01:00', readings: { '7': { metrics: { views: 10 } } } } }],
      ['tokyo', { post: { published: '2026-11-21T08:00:00+09:00', readings: { '7': { metrics: { views: 20 } } } } }],
      ['tie-a', { post: { published: '2026-11-21T01:00:00+02:00', readings: { '7': { metrics: { views: 30 } } } } }],
      ['nyc', {
        reel: { published: '2026-11-20T23:30:00-05:00', readings: { '7': { metrics: { views: 40 } } } },
        post: { published: '2026-11-20T23:30:00-05:00', readings: { '7': { metrics: { views: 41 } } } },
      }],
    ]
    for (const [post, insights] of posts) {
      write(join(content, 'published', post, 'insights.json'), insights)
      write(join(renders, post, 'handoff.json'), handoff(post, VESTING))
    }
    const { rows } = JSON.parse(run('report', '--json', `--content=${content}`, `--renders=${renders}`).out)
    expect(rows.map((row: Record<string, unknown>) => [row.post, row.kind, row.published, row.weekday, row.hour])).toEqual([
      ['nyc', 'post', '2026-11-20', 'Fri', '23:30'],
      ['nyc', 'reel', '2026-11-20', 'Fri', '23:30'],
      ['tie-a', 'post', '2026-11-21', 'Sat', '01:00'],
      ['tokyo', 'post', '2026-11-21', 'Sat', '08:00'],
      ['rome', 'post', '2026-11-20', 'Fri', '22:45'],
    ])
  })
})

describe('a post with no Handoff', () => {
  test('in a flat folder it is still reported with the hook of its entry, without emoji, no creative choices and a one-line warning', () => {
    const { content, renders } = page()
    const file = write(join(content, 'film', 'insights.json'), {
      reel: { published: '2026-11-20T11:45:00+01:00', hook: '💼 Looking for a job in Turin? They hire. 🚀', readings: { '2': { metrics: { views: 80, reach: 20, saved: 1 } } } },
    })
    const { out, err, code } = run('report', '--json', `--content=${content}`, `--renders=${renders}`)
    expect(code).toBe(0)
    const [row] = JSON.parse(out).rows
    expect([row.post, row.kind, row.hook, row.model, row.outfit, row.slides]).toEqual(['film', 'reel', 'Looking for a job in Turin? They hire.', '', '', ''])
    expect([row.published, row.hour, row.views, row.saved_pct]).toEqual(['2026-11-20', '11:45', 80, 5.0])
    expect(err.split('\n').filter(Boolean)).toHaveLength(1)
    expect(err).toContain(file)
    expect(err).toContain('no Handoff')
  })

  test('without a hook either, the hook is empty', () => {
    const { content, renders } = page()
    write(join(content, 'published', 'film', 'insights.json'), { reel: { published: '2026-11-20T11:45:00Z', readings: { '2': { metrics: { reach: 10 } } } } })
    const [row] = JSON.parse(run('report', '--json', `--content=${content}`, `--renders=${renders}`).out).rows
    expect([row.post, row.hook, row.reach]).toEqual(['film', '', 10])
  })

  test('a post with a Handoff keeps the hook of the Handoff and prints no warning', () => {
    const { content, renders } = page()
    write(join(content, 'published', 'astra', 'insights.json'), { post: { published: '2026-11-20T11:45:00Z', hook: 'Caption line 🚀', readings: { '2': { metrics: {} } } } })
    write(join(renders, 'astra', 'handoff.json'), handoff('astra', VESTING))
    const { out, err } = run('report', '--json', `--content=${content}`, `--renders=${renders}`)
    expect(JSON.parse(out).rows[0].hook).toBe('How does vesting work? Three facts.')
    expect(err).toBe('')
  })
})

describe('the reader test', () => {
  test('reader_score and reader_below come from reader_test of publication.json, yes/no in the TSV, empty when unreadable', () => {
    const { content, renders } = page()
    const folder = join(content, 'published', 'astra')
    write(join(folder, 'insights.json'), { post: { published: '2026-12-18T10:00:00+01:00', readings: { '2': { metrics: { views: 10, reach: 8, saved: 1 } } } } })
    write(join(renders, 'astra', 'handoff.json'), handoff('astra', VESTING))
    write(join(folder, 'publication.json'), { reader_test: { variant: '05', score: 8, below_threshold: true } })
    const args = [`--content=${content}`, `--renders=${renders}`]
    const [row] = JSON.parse(run('report', '--json', ...args).out).rows
    expect([row.reader_score, row.reader_below]).toEqual([8, true])
    expect(run('report', ...args).out.replace(/\n$/, '').split('\n')[1]!.split('\t').slice(-2)).toEqual(['8', 'yes'])
    write(join(folder, 'publication.json'), '[not an object]')
    expect(JSON.parse(run('report', '--json', ...args).out).rows[0].reader_score).toBeNull()
  })
})

describe('rates', () => {
  test('zero reach gives no rates, a zero watch time is 0.0 s, a null outfit stays null, and the TSV hook is on one line', () => {
    const { content, renders } = page()
    write(join(content, 'zero-reach', 'insights.json'), {
      reel: { published: '2026-11-25T14:00:00Z', readings: { '2': { metrics: { views: 50, reach: 0, saved: 5, shares: 2, ig_reels_avg_watch_time: 0 } } } },
    })
    write(join(renders, 'zero-reach', 'handoff.json'), handoff('zero-reach', { model: 'explainer', hook: 'Line one\n\tLine\r\ntwo', outfit: null, slides: ['cover', 'point', 'point'] }))
    const args = [`--content=${content}`, `--renders=${renders}`]
    expect(run('report', ...args).out.replace(/\n$/, '').split('\n')[1]!.split('\t')).toEqual([
      'zero-reach', 'reel', 'explainer', '2026-11-25', 'Wed', '14:00', '2', 'Line one Line two', '', 'cover-point-point',
      '50', '0', '5', '2', '', '', '', '0.0', '', '', '', '', '',
    ])
    const [row] = JSON.parse(run('report', '--json', ...args).out).rows
    expect([row.outfit, row.saved_pct, row.shares_pct, row.avg_watch_s]).toEqual([null, null, null, 0])
  })

  test('rates are on reach and rounded to one decimal as today (an exact tie goes to the even tenth); watch time is ms to s', () => {
    const { content, renders } = page()
    write(join(content, 'p', 'insights.json'), {
      reel: { published: '2026-11-25T14:00:00Z', readings: { '7': { metrics: { views: 999, reach: 400, saved: 9, shares: 11, ig_reels_avg_watch_time: 11250 } } } },
    })
    write(join(renders, 'p', 'handoff.json'), handoff('p', VESTING))
    const [row] = JSON.parse(run('report', '--json', `--content=${content}`, `--renders=${renders}`).out).rows
    expect([row.saved_pct, row.shares_pct, row.avg_watch_s]).toEqual([2.2, 2.8, 11.2])
  })
})

describe('states', () => {
  test('posts are found in flat folders and in every state folder, renamed states included', () => {
    const { content, renders } = page()
    for (const [folder, at] of [['film', '01'], ['approvati/card', '02'], ['published/reel-1', '03']] as const) {
      write(join(content, folder, 'insights.json'), { post: { published: `2026-11-${at}T10:00:00Z`, readings: { '2': { metrics: {} } } } })
    }
    const posts = (argv: string[]) => JSON.parse(run('report', '--json', `--content=${content}`, `--renders=${renders}`, ...argv).out).rows.map((row: { post: string }) => row.post)
    expect(posts([])).toEqual(['reel-1', 'film'])
    expect(posts(['--states=drafts,approvati,published'])).toEqual(['reel-1', 'card', 'film'])
  })
})
