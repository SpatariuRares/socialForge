// The spoken words of a montage (ReelForge's tests/test_words.py): words.json on the cut
// timeline, the word refs of copy.json, the caption groups and the timings.json of the Voiceover.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { py } from '../../src/project/index.ts'
import * as words from '../../src/models/words.ts'
import { word, WordsError, type Word } from '../../src/models/words.ts'

const said = (...spoken: Array<[string, number, number]>): Word[] => spoken.map(([text, start, end]) => word(text, start, end))

function load(data: unknown): Word[] {
  const folder = mkdtempSync(join(tmpdir(), 'words-'))
  try {
    if (data !== null) writeFileSync(join(folder, 'words.json'), typeof data === 'string' ? data : JSON.stringify(data))
    return words.load(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

function stop(data: unknown): string {
  try {
    load(data)
  } catch (error) {
    expect(error).toBeInstanceOf(WordsError)
    return (error as Error).message
  }
  throw new Error('no stop')
}

describe('load', () => {
  it('gives the words of words.json in order', () => {
    expect(load([{ word: 'Ciao', start: 0.1, end: 0.4 }, { word: 'a', start: 0.5, end: 0.6 }])).toEqual(said(['Ciao', 0.1, 0.4], ['a', 0.5, 0.6]))
  })

  it('stops on a missing or malformed words.json, naming the problem', () => {
    expect(stop(null)).toContain('words.json is missing')
    expect(stop('{')).toContain('not JSON')
    expect(stop({ word: 'x' })).toContain('not a list of words')
    expect(stop([{ word: 'a', start: 0, end: 1 }, {}])).toContain('word 2 has no text')
    expect(stop([{ word: 'a', start: '0', end: 1 }])).toContain('word 1 (a) without start and end in seconds')
    expect(stop([{ word: 'a', start: 1, end: 0.5 }])).toContain('word 1 (a) ends before it starts')
    expect(stop([{ word: 'a', start: 1, end: 1.2 }, { word: 'b', start: 0.5, end: 0.6 }])).toContain('word 2 (b) starts at 0.5, before word 1')
  })
})

describe('ref', () => {
  const WORDS = said(['Oh,', 0, 0.2], ['Claude', 0.3, 0.6], ['claude.', 1.0, 1.4], ['12%', 2, 2.4])

  it('is the first occurrence, case and punctuation aside', () => {
    expect(words.ref(WORDS, 'claude')).toBe(WORDS[1])
    expect(words.ref(WORDS, 'OH')).toBe(WORDS[0])
    expect(words.ref(WORDS, '12%')).toBe(WORDS[3])
  })

  it('with a number is the n-th occurrence', () => {
    expect(words.ref(WORDS, 'Claude#2')).toBe(WORDS[2])
  })

  it('that matches no word stops', () => {
    for (const [name, times] of [
      ['Claude#3', '2 times'],
      ['Fable', '0 times'],
    ]) {
      expect(() => words.ref(WORDS, name!)).toThrow(new WordsError(`the word ref «${name}» matches no word of words.json (${times})`))
    }
  })
})

describe('groups', () => {
  const texts = (spoken: Word[]): string[] => words.groups(spoken).map((group) => group.words.map((w) => w.text).join(' '))

  it('has up to three words', () => {
    const spoken = said(...'a b c d e'.split(' ').map((w, n): [string, number, number] => [w, n * 0.3, n * 0.3 + 0.2]))
    expect(texts(spoken)).toEqual(['a b c', 'd e'])
  })

  it('has up to fifteen characters', () => {
    expect(texts(said(['costituzione', 0, 0.5], ['nuova', 0.6, 0.8], ['sì', 0.9, 1]))).toEqual(['costituzione', 'nuova sì'])
  })

  it('closes after punctuation and before a long silence', () => {
    expect(texts(said(['Oh,', 0, 0.2], ['senti', 0.3, 0.5], ['qua', 1.3, 1.5], ['ok', 1.6, 1.8]))).toEqual(['Oh,', 'senti', 'qua ok'])
  })

  it('shows until the next one, the last until the end', () => {
    const found = words.groups(said(['Oh,', 0.1, 0.3], ['senti', 0.5, 0.8], ['qua', 3.0, 3.2]), 5.0)
    expect(found.map((group) => [group.start, group.end])).toEqual([
      [0.06, 0.46],
      [0.46, 1.4],
      [2.96, 5.0],
    ])
  })
})

describe('timings', () => {
  it('is one block with the words, written as Python writes it', () => {
    expect(py.dumps(words.timings(said(['Ciao', 0.1, 0.4], ['a', 0.5, 0.6])))).toBe(
      '[{"start": 0, "end": 0.6, "words": [{"word": "Ciao", "start": 0.1, "end": 0.4}, {"word": "a", "start": 0.5, "end": 0.6}]}]',
    )
  })
})
