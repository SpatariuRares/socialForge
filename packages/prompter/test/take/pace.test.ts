import { describe, expect, test } from 'vitest'
import { createTake } from '../../src/take/index.ts'

describe('the pace', () => {
  test.each([
    [12, 'calm'], // 3 words per second
    [14, 'calm'], // 3.5
    [16, 'brisk'], // 4
    [18, 'brisk'], // 4.5
    [22, 'fast'], // 5.5
  ])('%i words in four seconds are %s', (words, band) => {
    expect(createTake().pace(words, 4, 10)).toEqual([{ type: 'pace', wordsPerSecond: words / 4, band }])
  })

  test('follows the bands of the settings', () => {
    expect(createTake({ calmUpTo: 2, briskUpTo: 2.5 }).pace(12, 4, 10)).toMatchObject([{ band: 'fast' }])
  })

  test('does not jump on one quick burst', () => {
    const take = createTake()
    take.pace(12, 4, 10)
    expect(take.pace(20, 4, 12)).toMatchObject([{ band: 'brisk' }])
  })

  test('reaches the new speed when it lasts', () => {
    const take = createTake()
    take.pace(12, 4, 10)
    for (const at of [12, 14, 16]) take.pace(20, 4, at)
    expect(take.pace(20, 4, 18)).toMatchObject([{ band: 'fast' }])
  })

  test('does not flicker around a limit', () => {
    const take = createTake()
    const shown = [15, 13.6, 14.4, 13.6, 14.4].flatMap((words, i) => take.pace(words, 4, 10 + 2 * i))
    expect(shown.map((event) => event.type === 'pace' && event.band)).toEqual(Array(5).fill('brisk'))
  })

  test('the band is always that of the number shown', () => {
    const take = createTake()
    for (let words = 24; words > 8; words -= 0.7) {
      const [event] = take.pace(words, 4, 100 - words)
      if (event?.type !== 'pace') throw new Error('no pace')
      expect(event.band).toBe(event.wordsPerSecond > 4.5 ? 'fast' : event.wordsPerSecond > 3.5 ? 'brisk' : 'calm')
    }
  })

  test('starts anew after a long silence', () => {
    const take = createTake()
    take.pace(24, 4, 10)
    expect(take.pace(12, 4, 40)).toEqual([{ type: 'pace', wordsPerSecond: 3, band: 'calm' }])
  })

  test('says nothing from too little speech', () => {
    expect(createTake().pace(2, 0.3, 10)).toEqual([])
    expect(createTake().pace(0, 0, 10)).toEqual([])
  })
})
