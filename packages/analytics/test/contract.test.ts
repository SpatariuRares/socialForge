// The examples of contracts/insights, read the way a page holds them: each
// one as the insights.json beside a post.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { COLUMNS, page, run, write } from './support.ts'

const examples = fileURLToPath(new URL('../../../contracts/insights/examples/', import.meta.url))
const names = (kind: 'valid' | 'invalid') => readdirSync(join(examples, kind)).filter((name) => name.startsWith('insights-'))

describe('every valid insights.json of the contract examples', () => {
  test.each(names('valid'))('%s is reported without an error', (name) => {
    const { content } = page()
    write(join(content, 'published', 'example', 'insights.json'), readFileSync(join(examples, 'valid', name), 'utf8'))
    const { code, out } = run('report', '--json', `--content=${content}`)
    expect(code).toBe(0)
    expect(JSON.parse(out).schema_version).toBe(1)
  })

  test('there is at least one example of each sort', () => {
    expect(names('valid').length).toBeGreaterThan(1)
    expect(names('invalid').length).toBeGreaterThan(1)
  })
})

describe('the kinds of the contract examples', () => {
  test('are the formats publication.json records, as Studio writes them', () => {
    const page = join(examples, 'page', 'content')
    const files = [
      ...names('valid').map((name) => join(examples, 'valid', name)),
      join(page, '2026-11-21-example-film', 'insights.json'),
      join(page, 'published', '2026-11-20-example-reel', 'insights.json'),
    ]
    const kinds = new Set(files.flatMap((file) => Object.keys(JSON.parse(readFileSync(file, 'utf8')))))
    expect([...kinds].sort()).toEqual(['carousel', 'reel'])
    const report = JSON.parse(readFileSync(join(examples, 'valid', 'report.json'), 'utf8'))
    expect(report.rows.map((row: { kind: string }) => row.kind).sort()).toEqual(['carousel', 'reel'])
  })
})

describe('every invalid insights.json of the contract examples', () => {
  test.each(names('invalid'))('%s stops with one line naming the file', (name) => {
    const { content } = page()
    const file = write(join(content, 'published', 'example', 'insights.json'), readFileSync(join(examples, 'invalid', name), 'utf8'))
    const { code, out, err } = run('report', `--content=${content}`)
    expect([code, out]).toEqual([1, ''])
    expect(err.trimEnd().includes('\n')).toBe(false)
    expect(err).toContain(file)
  })
})

describe('the report example of the contract', () => {
  test('is the JSON the command prints for the example page', () => {
    const page = join(examples, 'page')
    const { code, out } = run('report', '--json', `--content=${join(page, 'content')}`, `--renders=${join(page, 'renders')}`)
    expect(code).toBe(0)
    const expected = JSON.parse(readFileSync(join(examples, 'valid', 'report.json'), 'utf8'))
    expect(JSON.parse(out)).toEqual(expected)
    for (const row of expected.rows) expect(Object.keys(row)).toEqual(COLUMNS)
  })
})
