import { describe, expect, it } from 'vitest'
import { AssetsReadError, rethrownAs } from '../../src/assets/errors.ts'

class Theirs extends Error {}

describe('rethrownAs', () => {
  const reader = (what: string): string => {
    if (what === 'stop') throw new AssetsReadError('one line')
    if (what === 'bug') throw new TypeError('not ours')
    return what
  }
  const given = rethrownAs(Theirs, reader)

  it('returns what the reader returns', () => expect(given('ok')).toBe('ok'))
  it('throws the stop of the reader as the class of the package that gives it, with its message', () => {
    expect(() => given('stop')).toThrow(Theirs)
    expect(() => given('stop')).toThrow('one line')
  })
  it('leaves the other errors alone', () => expect(() => given('bug')).toThrow(TypeError))
})
