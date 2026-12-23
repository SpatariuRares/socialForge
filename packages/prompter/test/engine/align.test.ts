import { expect, test } from 'vitest'
import { layWords, readAlphabet, written } from '../../src/engine/align.ts'
import { VOCABULARY, sounds } from './support.ts'

const alphabet = readAlphabet(VOCABULARY)

const word = (word: string, start = 0, end = 0, confidence: number | null = 0.8) => ({ word, start, end, confidence })

test('the literal text joins repeated frames, keeps double letters and turns the bar into a space', () => {
  expect(written(sounds('_|p_al_laa__|d_i|_'), alphabet)).toBe('palla di')
})

test('a word said as written starts and ends where its letters are, with a perfect match', () => {
  const [casa, mia] = layWords([word('Casa'), word('mia.')], sounds('_____c_a_s_a__|__m_i_a___'), alphabet)
  expect(casa).toMatchObject({ word: 'Casa', heard: 'casa', confidence: 0.8 })
  expect(casa!.start).toBeCloseTo(0.1)
  expect(casa!.end).toBeCloseTo(0.24)
  expect(casa!.acoustic).toBeCloseTo(0)
  expect(mia).toMatchObject({ word: 'mia.', heard: 'mia' })
  expect(mia!.start).toBeCloseTo(0.34)
})

test('the match gets worse with the letters that sounded like others, averaged over the word', () => {
  const heard = sounds('_c_a_z_a_', { 5: { z: 0.8, s: 0.1 } })
  const [casa] = layWords([word('casa')], heard, alphabet)
  expect(casa!.heard).toBe('caza')
  // ln(0.1 / 0.8) over four letters
  expect(casa!.acoustic).toBeCloseTo(-0.52, 2)
})

test('double letters need a blank between them', () => {
  const [palla] = layWords([word('palla')], sounds('_p_a_l_l_a_'), alphabet)
  expect(palla!.acoustic).toBeCloseTo(0)
  expect(palla!.heard).toBe('palla')
})

test('a number in digits is laid as it is said', () => {
  const [number] = layWords([word('1.000')], sounds('_m_i_l_l_e_'), alphabet)
  expect(number).toMatchObject({ word: '1.000', heard: 'mille' })
  expect(number!.acoustic).toBeCloseTo(0)
})

test('the apostrophe and the direction of the accent do not count', () => {
  const [word1, word2] = layWords([word("c'è"), word('perché')], sounds("_c_'_è_|_p_e_r_c_h_è_"), alphabet)
  expect(word1).toMatchObject({ heard: 'cè' })
  expect(word1!.acoustic).toBeCloseTo(0)
  expect(word2!.acoustic).toBeCloseTo(0)
})

test('a word without letters keeps the times of the context model and is never doubtful', () => {
  const laid = layWords([word('sì'), word('—', 0.2, 0.3, 0.5), word('no')], sounds('_s_i__|___n_o_'), alphabet)
  expect(laid[1]).toEqual({ word: '—', start: 0.2, end: 0.3, acoustic: 0, confidence: 0.5, heard: '' })
  expect(laid[2]!.heard).toBe('no')
})

test('a text too long for its sounds is not judged, and says what was heard near each word', () => {
  const laid = layWords([word('incontrovertibile', 0, 0.06), word('davvero', 0.06, 0.12)], sounds('_n_d_o'), alphabet)
  expect(laid.map(({ acoustic, heard, start }) => ({ acoustic, heard, start }))).toEqual([
    { acoustic: 0, heard: 'n', start: 0 },
    { acoustic: 0, heard: 'do', start: 0.06 },
  ])
})

test('sounds between two words go to the closest one, and those far from both to none', () => {
  const far = '_'.repeat(20)
  const [a, b] = layWords([word('suona'), word('bene')], sounds(`_s_u_s_u_o_n_a_|${far}z${far}_b_e_n_e_`), alphabet)
  expect(a!.heard).toBe('susuona')
  expect(b!.heard).toBe('bene')
})

test('no words, no sounds: nothing to lay', () => {
  expect(layWords([], sounds('____'), alphabet)).toEqual([])
  expect(layWords([word('ciao', 0, 0.1)], sounds(''), alphabet)).toEqual([{ word: 'ciao', start: 0, end: 0.1, acoustic: 0, confidence: 0.8, heard: '' }])
})
