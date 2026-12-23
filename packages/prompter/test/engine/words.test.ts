import { expect, test } from 'vitest'
import { wordsOf } from '../../src/engine/words.ts'

test('joins the pieces into words, with their times and the confidence of their letters', () => {
  const words = wordsOf({
    text: "L'idea nuova.",
    tokens: [' L', "'", 'idea', ' nuo', 'va', '.'],
    timestamps: [0.2, 0.28, 0.36, 0.8, 0.96, 1.2],
    durations: [0.08, 0.08, 0.16, 0.16, 0.08, 0.08],
    logProbs: [Math.log(0.9), Math.log(0.01), Math.log(0.4), Math.log(0.5), Math.log(0.5), Math.log(0.01)],
  })
  expect(words.map(({ word }) => word)).toEqual(["L'idea", 'nuova.'])
  expect(words[0]).toMatchObject({ start: 0.2, end: 0.52 })
  expect(words[1]).toMatchObject({ start: 0.8, end: 1.28 })
  // The geometric mean of 0.9 and 0.4
  expect(words[0]!.confidence).toBeCloseTo(0.6)
  expect(words[1]!.confidence).toBeCloseTo(0.5)
})

test('a model that gives no scores has no confidence', () => {
  expect(wordsOf({ text: 'sì', tokens: [' sì'], timestamps: [0], durations: [0.1], logProbs: [] })[0]!.confidence).toBeNull()
})

test('nothing said, no words', () => {
  expect(wordsOf({ text: '', tokens: [], timestamps: [], durations: [], logProbs: [] })).toEqual([])
})
