import { describe, expect, test } from 'vitest'
import { recording, swallowed, type Said } from './support.ts'

const slurred: Said = { slurred: swallowed }
const kinds = (r: ReturnType<typeof recording>) => r.moments.map((moment) => moment.kind)

describe('a phrase said again', () => {
  test('closes the stumble it repeats and turns the box green', () => {
    const r = recording()
    r.say('Oggi ti racconto una storia familiare.', slurred)
    const events = r.say('Oggi ti racconto una storia familiare.')
    expect(r.box).toEqual({ state: 'ok' })
    expect(r.moments).toMatchObject([
      { id: 1, kind: 'stumble', repeated_by: 2 },
      { id: 2, kind: 'repetition', said: 'Oggi ti racconto una storia familiare.', clip: null },
    ])
    expect(events).toContainEqual({ type: 'moment', moment: r.moments[0] })
    expect(events).toContainEqual({ type: 'moment', moment: r.moments[1] })
  })

  test('is recognised after a restart word, with partly different words', () => {
    const r = recording()
    r.say('La mia cucina ha un aspetto familiare quando piove.', slurred)
    r.say('No, riprendiamo.')
    r.say('Anzi no, questa cucina ha un aspetto molto familiare se piove.')
    expect(r.moments).toMatchObject([{ repeated_by: 2 }, { kind: 'repetition' }])
  })

  test('is recognised when the first attempt was broken off', () => {
    const r = recording()
    r.say('Metti la pentola sul')
    r.say('Metti la pentola sul fuoco e aspetta dieci minuti prima di aggiungere il sale.')
    expect(kinds(r)).toEqual(['repetition'])
  })

  test('is recognised when only its beginning is the same', () => {
    const r = recording()
    r.say('Prima di partire controlla le gomme e poi anche la pressione dell olio nel motore.')
    r.say('Prima di partire controlla le gomme perché in autostrada bucare diventa un problema serio.')
    expect(kinds(r)).toEqual(['repetition'])
  })

  test('is recognised when it starts again from the last part', () => {
    const r = recording()
    r.say('Prima di partire controlla le gomme e scrivimi un messaggio familiare.', slurred)
    r.say('e scrivimi un messaggio familiare.')
    expect(r.moments).toMatchObject([{ repeated_by: 2 }, { kind: 'repetition' }])
  })

  test('that comes out badly is a new stumble, and the good one closes both', () => {
    const r = recording()
    r.say('Oggi ti racconto una storia familiare.', slurred)
    r.say('Oggi ti racconto una storia familiare.', slurred)
    expect(r.box.state).toBe('not-ok')
    expect(kinds(r)).toEqual(['stumble', 'stumble'])
    r.say('Oggi ti racconto una storia familiare.')
    expect(r.moments).toMatchObject([{ repeated_by: 3 }, { repeated_by: 3 }, { kind: 'repetition' }])
  })

  test('in more than one piece closes the stumble with the piece that has the doubtful word', () => {
    const r = recording()
    r.say('Stasera cuciniamo la pasta fresca con le zucchine e un sapore familiare.', slurred)
    r.say('Stasera cuciniamo la pasta fresca')
    expect(r.box.state).toBe('ok')
    expect(r.moments[0]).not.toHaveProperty('repeated_by')
    r.say('con le zucchine e un sapore familiare.')
    expect(r.moments[0]).toMatchObject({ repeated_by: 3 })
  })

  test('in one piece closes a stumble in the second half of what it repeats', () => {
    const r = recording()
    r.say('Stasera cuciniamo la pasta fresca')
    r.say('con un sapore molto familiare.', slurred)
    r.say('Stasera cuciniamo la pasta fresca con un sapore molto familiare.')
    expect(r.moments).toMatchObject([{ kind: 'stumble', repeated_by: 2 }, { kind: 'repetition' }])
  })

  test('is a repetition when the first one was OK too', () => {
    const r = recording()
    r.say('Scrivimi un commento con la parola mare.')
    r.say('Scrivimi un commento con la parola mare.')
    expect(kinds(r)).toEqual(['repetition'])
  })

  test('leaves the first moment it returned as it was', () => {
    const r = recording()
    r.say('Oggi ti racconto una storia familiare.', slurred)
    const before = r.moments
    r.say('Oggi ti racconto una storia familiare.')
    expect(before[0]).not.toHaveProperty('repeated_by')
  })
})

describe('is not a repetition', () => {
  test.each([
    ['a short common answer', 'Sì, ok.', 'Sì, ok.'],
    ['a common phrase without words of its own', 'E non lo so.', 'E non lo so.'],
    ['a new phrase on the same subject', 'La pentola va sul fuoco basso.', 'Il sale nella pentola si aggiunge dopo.'],
    ['a new phrase with the same small words', 'Non so se hai mai visto una balena.', 'E se poi non hai una barca la puoi affittare.'],
    ['a longer phrase that names again a thing already named', 'E pure la nonna di Pinocchio.', 'Ho cercato ricette in biblioteca, sui giornali, al mercato, dalla nonna di Pinocchio e poi mi sono arreso.'],
  ])('%s', (_, first, second) => {
    const r = recording()
    r.say(first)
    r.say(second)
    expect(r.moments).toEqual([])
  })

  test('a phrase said again after more than a minute', () => {
    const r = recording()
    r.say('Scrivimi un commento con la parola mare.')
    r.say('Scrivimi un commento con la parola mare.', { after: 70 })
    expect(r.moments).toEqual([])
  })
})
