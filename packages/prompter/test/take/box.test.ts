import { describe, expect, test } from 'vitest'
import type { TakeEvent } from '../../src/types.ts'
import { createTake } from '../../src/take/index.ts'
import { heard, recording, swallowed } from './support.ts'

const boxes = (events: TakeEvent[]) => events.flatMap((event) => (event.type === 'box' ? [event.box.state] : []))

describe('the box', () => {
  test('is grey while the author speaks and gets its colour at the pause', () => {
    expect(boxes(recording().say('Oggi parliamo di cucina.'))).toEqual(['speaking', 'ok'])
  })

  test('does not take the colour of the phrase before in the middle of a new one', () => {
    const take = createTake()
    take.speaking(true, 1)
    take.speaking(false, 3)
    take.speaking(true, 3.5)
    expect(boxes(take.phrase(heard('Oggi parliamo di cucina.', 1)))).toEqual([])
  })

  test('waits for the last phrase before it takes a colour', () => {
    const take = createTake()
    take.speaking(true, 1)
    take.speaking(false, 2.5)
    take.speaking(true, 3)
    take.speaking(false, 5)
    expect(boxes(take.phrase(heard('Oggi parliamo di cucina.', 1)))).toEqual([])
    expect(boxes(take.phrase(heard('E poi anche di mare.', 3.3)))).toEqual(['ok'])
  })

  test('stays grey when a long phrase arrives in pieces and the author goes on, then tells what was wrong in the first', () => {
    const take = createTake()
    take.speaking(true, 1)
    expect(boxes(take.phrase(heard('Una storia familiare', 1, { slurred: swallowed })))).toEqual([])
    expect(boxes(take.tick(14))).toEqual([])
    expect(boxes(take.speaking(false, 17))).toEqual([])
    expect(take.phrase(heard('che comincia in una cucina di campagna vicino al mare.', 13.5))).toContainEqual(
      { type: 'box', box: { state: 'not-ok', words: ['familiare'], from: 'Una storia familiare' } },
    )
  })

  test('shows at the next pause a NOT OK that arrived too late for its own', () => {
    const take = createTake()
    take.speaking(true, 1)
    take.speaking(false, 2)
    take.speaking(true, 2.5)
    take.phrase(heard('Una storia familiare.', 1, { slurred: swallowed }))
    take.speaking(false, 4.2)
    const events = take.phrase(heard('Adesso parliamo di cucina.', 2.8))
    expect(events).toContainEqual({ type: 'box', box: { state: 'not-ok', words: ['familiare'], from: 'Una storia familiare' } })
  })

  test.each([
    ['a cough', '', 'h'],
    ['a filler', 'Uh.', 'u'],
    ['a noise written in another alphabet', 'Угу.', 'u'],
    ['a restart word', 'No, riprendiamo.', 'no riprendiamo'],
  ])('goes back to what it was after %s', (_, said, literal) => {
    const r = recording()
    r.say('Una storia familiare.', { slurred: swallowed })
    const red = r.box
    expect(boxes(r.say(said, { heard: literal }))).toEqual(['speaking', 'not-ok'])
    expect(r.box).toEqual(red)
    expect(r.moments).toHaveLength(1)
  })

  test('goes back to grey, not to the colour of the phrase before, when no phrase ever comes for what was said', () => {
    const r = recording()
    r.say('Oggi parliamo di cucina.')
    r.take.speaking(true, 10)
    r.take.speaking(false, 12)
    expect(boxes(r.take.tick(13))).toEqual([])
    expect(boxes(r.take.tick(21))).toEqual(['idle'])
    expect(boxes(r.take.tick(22))).toEqual([])
  })

  test('shows the verdict that was waiting when the phrase after it is lost', () => {
    const take = createTake()
    take.speaking(true, 1)
    take.speaking(false, 2)
    take.speaking(true, 2.5)
    take.phrase(heard('Una storia familiare.', 1, { slurred: swallowed }))
    take.speaking(false, 5)
    expect(boxes(take.tick(14))).toEqual(['not-ok'])
  })

  test('does not lose a NOT OK not shown yet when the next phrase puts another one right', () => {
    const r = recording()
    r.say('Una storia familiare di mare.', { slurred: swallowed })
    const { take } = r
    const second = heard('Il forno deve essere caldissimo.', 5, { slurred: { caldissimo: { heard: 'cam', acoustic: -3, confidence: 0.5 } } })
    const again = heard('Una storia familiare di mare.', 8)
    take.speaking(true, 5)
    take.speaking(false, second.end)
    take.speaking(true, 8)
    expect(boxes(take.phrase(second))).toEqual([])
    take.speaking(false, again.end)
    expect(take.phrase(again)).toContainEqual({ type: 'box', box: { state: 'not-ok', words: ['caldissimo'], from: 'Il forno deve essere' } })
    expect(take.moments()[0]).toMatchObject({ repeated_by: 3 })
  })

  test('starts again from the phrase, not from the restart words before it', () => {
    const r = recording()
    r.say('No, anzi no, una storia davvero molto familiare.', { slurred: swallowed })
    expect(r.box).toMatchObject({ from: 'una storia davvero molto' })
  })
})
