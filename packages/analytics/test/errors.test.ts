import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { handoff, page, run, write } from './support.ts'

const valid = (readings: object, extra: object = {}) => JSON.stringify({ reel: { published: '2026-11-20T10:00:00+00:00', ...extra, readings } })

describe('an invalid checkpoint', () => {
  test.each(['0', '-1', 'abc', '²', '7.5'])('«%s» stops with one line and prints nothing', (bad) => {
    const { content } = page()
    expect(run('report', bad, `--content=${content}`)).toEqual({
      out: '',
      err: `«${bad}» is not a checkpoint: pass a positive integer day, such as 2, 7 or 28\n`,
      code: 1,
    })
  })

  test('--help prints the usage', () => {
    const help = run('--help')
    expect([help.code, help.err]).toEqual([0, ''])
    expect(help.out).toMatch(/^Usage: forge-analytics report \[checkpoint\] \[--json\] --content=<folder>/)
  })

  test('an unknown flag or a missing content folder shows how to use the command', () => {
    const { content } = page()
    const bogus = run('report', '--bogus', `--content=${content}`)
    expect([bogus.out, bogus.code]).toEqual(['', 2])
    expect(bogus.err).toMatch(/^Usage: forge-analytics report/)
    const missing = run('report')
    expect([missing.out, missing.code]).toEqual(['', 2])
    expect(missing.err).toContain('--content')
  })
})

describe('a malformed insights.json', () => {
  const cases: [string, string][] = [
    ['not JSON', '{bad json'],
    ['a root that is not an object', '[]'],
    ['an entry that is not an object', JSON.stringify({ reel: 'bad' })],
    ['no readings', JSON.stringify({ reel: { id: '1' } })],
    ['readings that are not an object', JSON.stringify({ reel: { readings: [] } })],
    ['a zero day', JSON.stringify({ reel: { readings: { '0': { metrics: {} } } } })],
    ['a negative day', JSON.stringify({ reel: { readings: { '-2': { metrics: {} } } } })],
    ['a day in words', JSON.stringify({ reel: { readings: { seven: { metrics: {} } } } })],
    ['a day in a non-ASCII digit', JSON.stringify({ reel: { readings: { '²': { metrics: {} } } } })],
    ['no published', JSON.stringify({ reel: { readings: { '7': { metrics: {} } } } })],
    ['an invalid published', JSON.stringify({ reel: { published: 'not-a-date', readings: { '7': { metrics: {} } } } })],
    ['a published date only', JSON.stringify({ reel: { published: '2026-11-20', readings: { '7': { metrics: {} } } } })],
    ['a published without offset', JSON.stringify({ reel: { published: '2026-11-20T10:00:00', readings: { '7': { metrics: {} } } } })],
    ['an impossible published', JSON.stringify({ reel: { published: '2026-02-30T10:00:00Z', readings: { '7': { metrics: {} } } } })],
    ['a reading that is not an object', valid({ '7': 'bad' })],
    ['a reading without metrics', valid({ '7': {} })],
    ['a metric that is text', valid({ '7': { metrics: { reach: 100, saved: 'bad' } } })],
    ['a metric that is a boolean', valid({ '7': { metrics: { views: true } } })],
    ['a hook that is not text', valid({ '2': { metrics: {} } }, { hook: 42 })],
  ]

  test.each(cases)('with %s stops with one line naming the file', (_label, payload) => {
    const { content } = page()
    const file = write(join(content, 'published', 'p1', 'insights.json'), payload)
    const { out, err, code } = run('report', `--content=${content}`)
    expect([out, code]).toEqual(['', 1])
    expect(err.endsWith('\n') && !err.slice(0, -1).includes('\n')).toBe(true)
    expect(err).toContain(file)
  })

  test('a malformed reading stops the report even when the checkpoint selects another day', () => {
    const { content } = page()
    const file = write(join(content, 'published', 'p1', 'insights.json'), valid({ '2': 'corrupt', '7': { metrics: { views: 10 } } }))
    const { out, err, code } = run('report', '7', `--content=${content}`)
    expect([out, code]).toEqual(['', 1])
    expect(err).toContain(file)
  })
})

describe('entries that have nothing to report', () => {
  test('an entry with no readings yet, without published, is skipped cleanly; so is one without the checkpoint', () => {
    const { content } = page()
    write(join(content, 'published', 'p1', 'insights.json'), { reel: { id: '1', readings: {} }, post: { published: '2026-11-20T10:00:00Z', readings: { '2': { metrics: {} } } } })
    const all = run('report', '--json', `--content=${content}`)
    expect(all.code).toBe(0)
    expect(JSON.parse(all.out).rows.map((row: { kind: string }) => row.kind)).toEqual(['post'])
    const seven = run('report', '7', '--json', `--content=${content}`)
    expect([seven.code, seven.err, JSON.parse(seven.out).rows]).toEqual([0, '', []])
  })
})

describe('a malformed Handoff', () => {
  test.each([
    ['not JSON', '{'],
    ['an unknown version', JSON.stringify({ ...handoff('p1', { model: 'm', hook: 'h', outfit: null, slides: [] }), handoff_version: 2 })],
    ['slides that are not a list', JSON.stringify({ ...handoff('p1', { model: 'm', hook: 'h', outfit: null, slides: [] }), creative: { hook: 'h', outfit: null, slides: 'a-b' } })],
  ])('with %s stops with one line naming it', (_label, payload) => {
    const { content, renders } = page()
    write(join(content, 'published', 'p1', 'insights.json'), valid({ '2': { metrics: {} } }))
    const file = write(join(renders, 'p1', 'handoff.json'), payload)
    const { out, err, code } = run('report', `--content=${content}`, `--renders=${renders}`)
    expect([out, code]).toEqual(['', 1])
    expect(err.trimEnd().includes('\n')).toBe(false)
    expect(err).toContain(file)
  })
})
