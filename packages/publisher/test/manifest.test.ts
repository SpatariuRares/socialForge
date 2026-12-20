// Lengths in manifest.json are counted in Unicode code points, as the schema
// (JSON Schema maxLength) and Studio count them: an emoji is one character.
import { describe, expect, it } from 'vitest'

import withOptions from '../../../contracts/queue/examples/valid/manifest-options.json'
import { parseManifest } from '../src/manifest'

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
