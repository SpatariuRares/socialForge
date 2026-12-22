// Port of ReelForge 0.16.0 tests/test_language.py: the content language, `page.language` of
// reelforge.toml, picks the fixed texts the engine writes into a post (language.ts). The examples
// composed in English (EnglishPostTest) are left out: composing posts is ReelForge's.
import { describe, expect, it } from 'vitest'
import { LANGUAGES, localized } from '../../src/project/language.ts'

describe('TablesTest', () => {
  it('test_every_language_has_the_same_texts', () => {
    const keys = new Map(Object.entries(LANGUAGES).map(([code, table]) => [code, new Set(Object.keys(table))]))
    expect(keys.has('it')).toBe(true)
    expect(keys.has('en')).toBe(true)
    for (const [, found] of keys) expect(found).toEqual(keys.get('it'))
  })

  it('test_a_placeholder_becomes_the_text_of_the_project_language', () => {
    // The language is the argument here: ReelForge reads it from config.project().
    expect(localized('<p>{{text:swipe}}</p>', 'it')).toBe('<p>Scorri →</p>')
    expect(localized('<p>{{text:swipe}}</p>', 'en')).toBe('<p>Swipe →</p>')
  })

  it('test_an_unknown_placeholder_names_itself', () => {
    expect(() => localized('{{text:nothing}}', 'it')).toThrow('{{text:nothing}}')
  })
})
