import { describe, expect, it } from 'vitest'
import { parsePublication } from '../server/publishing/publication'
import { readContract } from './contract'

interface Cases {
  valid: unknown[]
  invalid: { because: string; field: string; record: unknown }[]
}
const cases = readContract<Cases>('publications.json')

describe('parsePublication', () => {
  it.each(cases.valid.map((record) => [record]))('accepts a record the engine writes: %j', (record) => {
    expect(parsePublication(record)).toEqual({ ok: true, publication: record })
  })

  it.each(cases.invalid.map((c) => [c.because, c]))('refuses %s', (_because, c) => {
    const result = parsePublication(c.record)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.field).toBe(c.field)
  })

  it('accepts the optional reader_test object', () => {
    const record = { ...(cases.valid[0] as object), reader_test: { variant: 'a' } }
    expect(parsePublication(record).ok).toBe(true)
  })

  it('refuses a missing required field and an unknown field', () => {
    const { date: _date, ...withoutDate } = cases.valid[0] as Record<string, unknown>
    expect(parsePublication(withoutDate)).toMatchObject({ ok: false, field: 'date' })
    expect(parsePublication({ ...(cases.valid[0] as object), extra: 1 })).toMatchObject({ ok: false, field: 'extra' })
  })

  it('refuses repeated and empty formats', () => {
    const base = cases.valid[0] as object
    expect(parsePublication({ ...base, formats: ['reel', 'reel'] })).toMatchObject({ ok: false, field: 'formats' })
    expect(parsePublication({ ...base, formats: [] })).toMatchObject({ ok: false, field: 'formats' })
  })

  it.each(['p', 'reel', 'tv'])('accepts a permalink under /%s/, as the contract allows', (path) => {
    const record = { ...(cases.valid[0] as object), url: `https://www.instagram.com/${path}/EXAMPLE1/` }
    expect(parsePublication(record).ok).toBe(true)
  })

  it('refuses a /reels/ permalink, which the contract does not allow in publication.json', () => {
    const record = { ...(cases.valid[0] as object), url: 'https://www.instagram.com/reels/EXAMPLE1/' }
    expect(parsePublication(record)).toMatchObject({ ok: false, field: 'url' })
  })
})
