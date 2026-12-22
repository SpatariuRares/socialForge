// ReelForge's tests/test_brand_texts.py: the [texts] table of brand.toml. The caption composed by
// a model, the caption rules and the rules modules (imported, with their hooks) are out of the
// port: only LoadTest's reading and shape checks are here.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import * as brandTexts from '../../src/project/brand-texts.ts'
import { BrandError } from '../../src/project/brand-texts.ts'
import { remove, temporary } from './helpers-b.ts'

// The fake brand pack: a recipe page, nothing of the test brand pack.
const FAKE = `[texts]
hashtags = ["#ricette", "#cucinadicasa"]
closing = "Una ricetta al giorno: seguici!"
emoji = true
avoid = ["il libro esce domani"]
voice = "voce.md"
`

/** A fake brand pack in `folder`: brand.toml and the voice. */
function fakePack(folder: string, toml: string = FAKE): string {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'brand.toml'), toml)
  writeFileSync(join(folder, 'voce.md'), 'Del tu, corto.\n')
  return folder
}

describe('LoadTest', () => {
  let tmp: string
  beforeEach(() => {
    tmp = temporary('brand-texts')
  })
  afterEach(() => remove(tmp))

  const error = (toml: string): string => {
    try {
      brandTexts.load(fakePack(tmp, toml))
    } catch (raised) {
      expect(raised).toBeInstanceOf(BrandError)
      return (raised as Error).message
    }
    throw new Error('no BrandError')
  }

  it('test_the_pack_reads_its_texts', () => {
    const pack = brandTexts.load(fakePack(tmp))
    expect(pack.hashtags).toEqual(['#ricette', '#cucinadicasa'])
    expect(pack.closing).toBe('Una ricetta al giorno: seguici!')
    expect(pack.emoji).toBe(true)
    expect(pack.avoid).toEqual(['il libro esce domani'])
    expect(pack.voice).toBe(join(tmp, 'voce.md'))
    expect(pack.rules).toEqual([])
  })

  it('test_a_missing_file_or_field_stops_with_its_name', () => {
    expect(() => brandTexts.load(join(tmp, 'nessuno'))).toThrow(BrandError)
    expect(() => brandTexts.load(join(tmp, 'nessuno'))).toThrow('brand.toml')
    expect(error(FAKE.replace('closing = "Una', 'x = "Una'))).toContain('texts.closing')
    expect(error(FAKE.replace('"#ricette"', '"ricette"'))).toContain('texts.hashtags')
    expect(error(FAKE.replace('emoji = true', 'emoji = "sì"'))).toContain('texts.emoji')
    expect(error(FAKE.replace('voce.md', 'manca.md'))).toContain('texts.voice')
  })
})
