// Lengths in manifest.json are counted in Unicode code points, as the schema
// (JSON Schema maxLength) and Studio count them: an emoji is one character.
import { describe, expect, it } from 'vitest'

import invalidItems from '../../../contracts/queue/examples/invalid/manifest-invalid-items.json'
import invalidOptions from '../../../contracts/queue/examples/invalid/manifest-invalid-options.json'
import withOptions from '../../../contracts/queue/examples/valid/manifest-options.json'
import { parseManifest } from '../src/manifest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { queueItems, readManifest } from '../../studio/server/publishing/scheduling/manifest'

const [, CAROUSEL, IMAGE] = withOptions.items
const read = (item: unknown) => parseManifest(JSON.stringify({ version: 1, items: [item] }))

describe('the lengths of a manifest item', () => {
  it('count a caption of 2,200 emoji as 2,200 characters', () => {
    const result = read({ ...IMAGE!, caption: '😀'.repeat(2200) })

    expect(result).toMatchObject({ ok: true, warnings: [] })
  })

  it('still refuse a caption of 2,201 code points', () => {
    const result = read({ ...IMAGE!, caption: '😀'.repeat(2201) })

    expect(result).toMatchObject({ ok: true, items: [], warnings: ['manifest.json: item 1 skipped, caption is empty or longer than 2,200 characters'] })
  })

  it('count an alt text of 1,000 emoji as 1,000 characters', () => {
    const result = read({ ...CAROUSEL!, options: { alt_text: ['😀'.repeat(1000), null] } })

    expect(result).toMatchObject({ ok: true, warnings: [] })
  })

  it('still refuse an alt text of 1,001 code points', () => {
    const result = read({ ...CAROUSEL!, options: { alt_text: ['😀'.repeat(1001), null] } })

    expect(result).toMatchObject({ ok: true, items: [] })
  })
})

describe('the invalid items of the contract examples', () => {
  it('are each skipped with a warning, and the one valid item kept', () => {
    const items = parseManifest(JSON.stringify(invalidItems))

    expect(items).toMatchObject({ ok: true, items: [{ id: 'valid-reel' }] })
    expect(items.ok && items.warnings).toEqual([
      'manifest.json: item 1 skipped, `at` is not a moment with its offset',
      'manifest.json: item 2 skipped, `at` is not a moment with its offset',
      'manifest.json: item 3 skipped, unknown kind',
      'manifest.json: item 4 skipped, files is not a list of 1 to 1 URLs',
      'manifest.json: item 5 skipped, name is not a string',
      'manifest.json: item 6 skipped, no id',
      'manifest.json: item 7 skipped, not an object',
    ])
  })

  it('with invalid options are each skipped, and the one valid item kept', () => {
    const items = parseManifest(JSON.stringify(invalidOptions))

    expect(items).toMatchObject({ ok: true, items: [{ id: 'valid-reel' }] })
    expect(items.ok && items.warnings).toHaveLength(invalidOptions.items.length - 1)
  })
})

describe('every invalid manifest of the contract examples', () => {
  const dir = fileURLToPath(new URL('../../../contracts/queue/examples/invalid/', import.meta.url).href)
  const names = readdirSync(dir).filter((name) => /^manifest-.*\.json$/.test(name)).sort()

  /** The items Studio's reader skips, by their position, or `refused` when it reads none of them. */
  function studioSkips(text: string): string[] | 'refused' {
    try {
      return queueItems(readManifest(text, 'manifest.json')).skipped.map(({ index, problem }) => `item ${index + 1} skipped, ${problem}`)
    } catch {
      return 'refused'
    }
  }

  it.each(names)('%s is skipped by the publisher with the problems Studio skips it with', (name) => {
    const text = readFileSync(`${dir}${name}`, 'utf8')
    const read = parseManifest(text)

    const publisher = read.ok ? read.warnings.map((warning) => warning.replace(/^manifest\.json: /, '')) : 'refused'
    expect(publisher).toEqual(studioSkips(text))
  })
})
