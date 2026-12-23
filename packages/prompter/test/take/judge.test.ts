import { describe, expect, test } from 'vitest'
import { DEFAULT_SETTINGS } from '../../src/take/index.ts'
import { recording, swallowed } from './support.ts'

describe('a phrase', () => {
  test('is OK when both models heard the same words', () => {
    const r = recording()
    r.say('Oggi ti racconto una storia familiare.')
    expect(r.box).toEqual({ state: 'ok' })
    expect(r.moments).toEqual([])
  })

  test('is NOT OK when a word was swallowed, with the word and where to start again', () => {
    const r = recording()
    r.say('Oggi ti racconto una storia familiare.', { slurred: swallowed })
    expect(r.box).toEqual({ state: 'not-ok', words: ['familiare'], from: 'Oggi ti racconto una' })
  })

  test('leaves a stumble with both texts when it is NOT OK', () => {
    const r = recording()
    const events = r.say('Una storia familiare.', { slurred: swallowed })
    const stumble = {
      id: 1, kind: 'stumble', session: [0.5, 1.47], clip: null,
      said: 'Una storia familiare.', heard: 'una storia fam', words: ['familiare'],
    }
    expect(r.moments).toEqual([stumble])
    expect(events).toContainEqual({ type: 'moment', moment: stumble })
  })

  // -(-0.9) + 2 * (1 - 0.95) + 2 * (1 - 1) = 1, far from 3.
  test('is OK when a word is only a little off', () => {
    const r = recording()
    r.say('Una storia familiare.', { slurred: { familiare: { heard: 'familiare', acoustic: -0.9 } } })
    expect(r.box.state).toBe('ok')
  })

  test('is judged against the threshold of the settings', () => {
    const r = recording({ doubtfulFrom: 0.8 })
    r.say('Una storia familiare.', { slurred: { familiare: { heard: 'familiare', acoustic: -0.9 } } })
    expect(r.box.state).toBe('not-ok')
  })

  // 2.5 alone stays under 3; a confidence of 0.5 would add 1.
  test('pays nothing for a word without a confidence', () => {
    const word = { heard: 'familiare', acoustic: -2.5 }
    const without = recording()
    without.say('Una storia familiare.', { slurred: { familiare: { ...word, confidence: null } } })
    expect(without.box.state).toBe('ok')
    const unsure = recording()
    unsure.say('Una storia familiare.', { slurred: { familiare: { ...word, confidence: 0.5 } } })
    expect(unsure.box.state).toBe('not-ok')
  })

  test.each(['ti', "c'è"])('is not judged on the short word %s', (word) => {
    const r = recording()
    r.say(`Oggi ${word} una storia nuova.`, { slurred: { [word]: { heard: '', acoustic: -9 } } })
    expect(r.box.state).toBe('ok')
  })

  // Against "26000" the letters would have nothing in common: 0 + 2 * (1 - 0.5) + 2 = 3.
  test('is OK when a number written in digits was said well', () => {
    const r = recording()
    r.say('Costa 26.000 euro in totale.', { slurred: { 26000: { heard: 'ventiseimila', acoustic: 0, confidence: 0.5 } } })
    expect(r.box.state).toBe('ok')
  })

  test('is NOT OK when a number was swallowed', () => {
    const r = recording()
    r.say('Costa 26.000 euro in totale.', { slurred: { 26000: { heard: 'veila', acoustic: -2.4, confidence: 0.6 } } })
    expect(r.box).toMatchObject({ state: 'not-ok', words: ['26.000'] })
  })

  test('is not judged on accents and apostrophes, which the literal model may leave out', () => {
    const r = recording()
    r.say("L'attività è finita.", { slurred: { "l'attività": { heard: 'l attivita', acoustic: -2.5, confidence: 1 } } })
    expect(r.box.state).toBe('ok')
  })

  test('written in another alphabet is NOT OK', () => {
    const r = recording()
    r.say('Семья и работа.', { heard: 'se mi a e lavora' })
    expect(r.box).toEqual({ state: 'not-ok', words: [], from: 'se mi a e' })
    expect(r.moments).toMatchObject([{ kind: 'stumble', said: 'se mi a e lavora' }])
  })

  test('left empty by both models, or almost, changes nothing', () => {
    const r = recording()
    r.say('Una storia familiare.', { slurred: swallowed })
    const red = r.box
    r.say('', { heard: 'fa mirna' })
    expect(r.box).toEqual(red)
    expect(r.moments).toHaveLength(1)
  })

  test('left empty by the context model is NOT OK when the literal one wrote several words', () => {
    const r = recording()
    r.say('', { heard: 'lontra nuo ta' })
    expect(r.box).toEqual({ state: 'not-ok', words: [], from: 'lontra nuo ta' })
    expect(r.moments).toMatchObject([{ kind: 'stumble', said: 'lontra nuo ta', heard: 'lontra nuo ta', words: [] }])
  })
})

describe('a known word', () => {
  const slurred = { heard: 'ghita', acoustic: -6 }

  test('of the default list never turns the box red', () => {
    const r = recording()
    r.say('Lo trovi su GitHub, gratis.', { slurred: { github: slurred } })
    expect(r.box.state).toBe('ok')
  })

  test('is found whatever its case, accents and punctuation', () => {
    const r = recording({ knownWords: ['perché-no'] })
    r.say('Lo trovi su PERCHE’NO!', { slurred: { 'percheno': slurred } })
    expect(r.box.state).toBe('ok')
  })

  test('may have more than one word', () => {
    const settings = { knownWords: ['last 30 days'] }
    const slurredDays = { last: slurred, days: slurred }
    const known = recording(settings)
    known.say('Si chiama Last 30 Days, provala.', { slurred: slurredDays })
    expect(known.box.state).toBe('ok')
    const alone = recording(settings)
    alone.say('Sono stati days bellissimi.', { slurred: slurredDays })
    expect(alone.box).toMatchObject({ state: 'not-ok', words: ['days'] })
  })

  test('is found after an article joined to it, and when the model splits it', () => {
    const r = recording({ knownWords: ['openai', 'tiktok'] })
    r.say("Con l'OpenAI di Tik Tok.", { slurred: { "l'openai": slurred, tik: slurred, tok: slurred } })
    expect(r.box.state).toBe('ok')
  })

  test('list can be extended by the author', () => {
    const r = recording({ knownWords: [...DEFAULT_SETTINGS.knownWords, 'Goldoni'] })
    r.say('Ne parla Goldoni su Reddit.', { slurred: { goldoni: slurred, reddit: slurred } })
    expect(r.box.state).toBe('ok')
  })
})
