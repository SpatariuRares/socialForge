import { expect, test } from 'vitest'
import { cutPhrases, type Phrase } from '../../src/engine/phrases.ts'
import { SAMPLE_RATE } from '../../src/types.ts'
import { join, loudnessDetector, tone } from './support.ts'

/** What comes out of `audio`, fed in pieces of the given size as a microphone does. */
function cut(audio: Float32Array, piece = 1600) {
  const phrases: (Phrase & { from: number; to: number })[] = []
  const speaking: [boolean, number][] = []
  const cutter = cutPhrases(loudnessDetector(), {
    speaking: (...change) => speaking.push(change),
    phrase: (phrase) => phrases.push({ ...phrase, from: phrase.start / SAMPLE_RATE, to: phrase.end / SAMPLE_RATE }),
  })
  for (let at = 0; at < audio.length; at += piece) cutter.feed(audio.subarray(at, at + piece))
  return { phrases, speaking, cutter }
}

const silence = (seconds: number) => tone(seconds, 0)

test('a phrase keeps some silence around the voice, so that its first syllable is whole', () => {
  const audio = join(silence(1), tone(1), silence(1))
  const { phrases, speaking } = cut(audio)
  expect(phrases).toHaveLength(1)
  const [{ from, to, start, end, samples }] = phrases as [(typeof phrases)[0]]
  expect(from).toBeCloseTo(0.7, 1)
  expect(to).toBeCloseTo(2.15, 1)
  expect(samples).toEqual(audio.slice(start, end))
  expect(speaking.map(([on]) => on)).toEqual([true, false])
  expect(speaking[0]![1]).toBeCloseTo(1, 1)
  expect(speaking[1]![1]).toBeCloseTo(2, 1)
})

test('the size of the pieces does not matter', () => {
  const audio = join(silence(0.5), tone(1), silence(0.5), tone(0.6), silence(0.5))
  expect(cut(audio, 333).phrases).toEqual(cut(audio, 16_000).phrases)
})

test('a phrase never takes the sound of the one before', () => {
  const { phrases } = cut(join(tone(1), silence(0.4), tone(1), silence(1)))
  expect(phrases).toHaveLength(2)
  expect(phrases[1]!.start).toBeGreaterThanOrEqual(phrases[0]!.end)
  expect(phrases[0]!.start).toBe(0)
})

test('a speech without pauses is cut at its quietest point and loses nothing', () => {
  const audio = join(tone(8), tone(0.2, 0.05), tone(9), silence(1))
  const { phrases, speaking } = cut(audio)
  expect(phrases).toHaveLength(2)
  expect(phrases[0]!.to).toBeGreaterThan(8)
  expect(phrases[0]!.to).toBeLessThan(8.2)
  expect(phrases[1]!.start).toBe(phrases[0]!.end)
  expect(speaking).toHaveLength(2)
})

test('no phrase is longer than twelve seconds', () => {
  const { phrases } = cut(join(tone(40), silence(1)))
  for (const { from, to } of phrases) expect(to - from).toBeLessThan(12.2)
  expect(phrases.at(-1)!.to).toBeCloseTo(40.15, 1)
})

test('ending closes the phrase in progress, and the next one starts afresh with the clock running', () => {
  const { phrases, speaking, cutter } = cut(join(silence(1), tone(1)))
  expect(phrases).toHaveLength(0)
  cutter.end()
  expect(phrases[0]!.to).toBeCloseTo(2)
  expect(speaking.at(-1)).toEqual([false, 2])
  cutter.end()
  expect(phrases).toHaveLength(1)
  cutter.feed(join(silence(1), tone(1), silence(1)))
  expect(phrases[1]!.from).toBeCloseTo(2.7, 1)
})

test('a voice that stops just as the phrase is cut leaves no empty phrase behind', () => {
  const { phrases, speaking } = cut(join(tone(11.8), silence(1)))
  expect(phrases).toHaveLength(1)
  expect(phrases[0]!.to).toBeGreaterThan(11.8)
  expect(speaking.map(([on]) => on)).toEqual([true, false])
})
