import { describe, expect, test } from 'vitest'
import { recording, swallowed } from './support.ts'

const speech = 'Oggi ti racconto una storia di mare.'

/** What a phrase leaves when it is said after some speech. */
function after(said: string, how = {}) {
  const r = recording()
  r.say(speech)
  r.say(said, how)
  return r.moments
}

describe('a spoken note', () => {
  test.each([
    'Questa è andata bene.',
    'Ok, questa è andata bene.',
    'Secondo me questa è venuta benissimo.',
    'Questa parte qui mi è uscita bene, dai.',
    'Sta parte qui, tenila.',
    'Sta parte qui tenila',
    'Tieni questa.',
    'Tieni questa qui, per favore.',
    'Teniamo quest\'ultima.',
    'Questa la tengo.',
    'Tienila.',
    'Claude, questa tienila.',
    'Mi sa che questa è andata bene, la teniamo.',
    'Questa parte sulle barche la teniamo.',
    'Questa non la buttiamo.',
    'Questa non è andata male.',
    'Buona la prima.',
    'Ok, così va bene.',
    'Questa mi piace.',
    'Questa sì, tienila.',
    'Questa è perfetta, tienila così.',
    'Ok, questa va bene, andiamo avanti.',
    'Quella di prima era meglio.',
    'Tieni la prima.',
  ])('to keep: %s', (said) => {
    expect(after(said)).toMatchObject([{ kind: 'note', said, verdict: 'keep' }])
  })

  test.each([
    'Eliminala.',
    'Questa è andata male, la rifaccio.',
    'No, questa è andata malissimo.',
    'Taglia questa seconda parte.',
    'Taglia questa parte che non mi piace.',
    'Questa la buttiamo.',
    'Questa la buttiamo via.',
    'Ok no, sta roba qua buttala.',
    'Elimina questa.',
    'L\'ultima frase la rifaccio da capo.',
    'Taglio quella parte.',
    'Togli l\'inizio.',
    'Questa non è andata bene.',
    'Non tenere questa.',
    'Questa è da rifare.',
    'La rifaccio.',
    'Questa fa schifo, cancellala.',
    'Questa non mi piace.',
    'Questa no.',
    'Eliminala questa.',
    'Questa la elimini.',
    'Questa parte dove parlo di barche eliminala.',
    'Ho sbagliato, la rifaccio.',
    'Taglia.',
  ])('to drop: %s', (said) => {
    expect(after(said)).toMatchObject([{ kind: 'note', said, verdict: 'drop' }])
  })

  test.each([
    ['contradicts itself', 'Questa è andata bene, però la rifaccio.'],
    ['leaves a part out', 'Questa è andata bene, ma il finale non tanto.'],
    ['is a doubt', 'Questa non so se tenerla.'],
    ['is a doubt', 'Forse questa la teniamo.'],
    ['is a question', 'Questa la teniamo?'],
    ['is a question', 'Che facciamo con questa parte?'],
    ['says neither', 'Questa è andata così così.'],
  ])('has no verdict when it %s: %s', (_, said) => {
    expect(after(said)).toMatchObject([{ kind: 'note', said, verdict: null }])
  })

  test('is about the phrase just before it', () => {
    const r = recording()
    r.say(speech) // 0.5 to 2.8
    r.say('Tieni questa.')
    expect(r.moments).toMatchObject([{ kind: 'note', session: [3.3, 3.93], clip: null, about: { session: [0.5, 2.8], clip: null } }])
  })

  test('is about the last phrase that says something, past asides and other notes', () => {
    const r = recording()
    r.say(speech)
    r.say('Ok.')
    r.say('Questa è andata bene.')
    r.say('Anzi no, riprendiamo.')
    r.say('Eliminala.')
    expect(r.moments).toMatchObject([{ about: { session: [0.5, 2.8], clip: null } }, { about: { session: [0.5, 2.8], clip: null } }])
  })

  test('is about nothing when nothing was said before', () => {
    const r = recording()
    r.say('Taglia questa seconda parte.')
    expect(r.moments).toMatchObject([{ kind: 'note', about: null }])
  })

  test('at the end of a longer phrase is about the rest of it', () => {
    const r = recording()
    r.say('Domani ti racconto una storia di mare. Ok, questa è andata bene.')
    // Seven words from 0.5, then the note from the eighth.
    expect(r.moments).toMatchObject([
      { kind: 'note', said: 'Ok, questa è andata bene.', session: [2.83, 4.47], about: { session: [0.5, 2.8], clip: null }, verdict: 'keep' },
    ])
  })

  test('at the end of a longer phrase is found without punctuation', () => {
    expect(after('domani invece andiamo in montagna taglia questa parte')).toMatchObject([
      { kind: 'note', said: 'taglia questa parte', verdict: 'drop' },
    ])
  })

  test('at the end of a longer phrase leaves the rest to be judged', () => {
    const r = recording()
    r.say('Domani ti racconto una storia familiare. Questa la rifaccio.', { slurred: swallowed })
    expect(r.box).toEqual({ state: 'not-ok', words: ['familiare'], from: 'Domani ti racconto una' })
    expect(r.moments).toMatchObject([
      { id: 1, kind: 'stumble', said: 'Domani ti racconto una storia familiare.' },
      { id: 2, kind: 'note', verdict: 'drop' },
    ])
  })

  test('before a new attempt in the same phrase leaves it to be judged', () => {
    const r = recording()
    r.say(speech)
    r.say('Questa è andata male, la rifaccio. Oggi ti racconto una storia di mare.')
    expect(r.moments).toMatchObject([
      { kind: 'note', said: 'Questa è andata male, la rifaccio.', verdict: 'drop', about: { session: [0.5, 2.8], clip: null } },
      { kind: 'repetition', said: 'Oggi ti racconto una storia di mare.' },
    ])
  })

  test('is never judged and leaves the box as it was', () => {
    const r = recording()
    r.say('Una storia familiare.', { slurred: swallowed })
    const red = r.box
    r.say('Questa è andata bene.')
    expect(r.box).toEqual(red)
    const green = recording()
    green.say(speech)
    green.say('Questa parte eliminala.', { slurred: { eliminala: { heard: 'emila', acoustic: -8 } } })
    expect(green.box).toEqual({ state: 'ok' })
    expect(green.moments).toMatchObject([{ kind: 'note', verdict: 'drop' }])
  })
})

describe('ordinary speech is not a note', () => {
  test.each([
    'E poi elimina i semi.',
    'La tieni sul telefono.',
    'Se tieni premuto si apre il menu.',
    'Tieni questa app sul telefono.',
    'Tieni questa a mente.',
    'Questa azienda è andata bene.',
    'Le vacanze sono andate bene.',
    'La cena è andata male.',
    'Se questa è andata bene, prova anche la prossima.',
    'Se non ti serve, eliminala.',
    'Scarica la foto e poi tagliala in quattro.',
    'Quando la lampada si rompe, buttala.',
    'Lascia un commento con la parola mare.',
    'Salva questo video.',
    'Taglia la cipolla.',
    'Taglia la parte verde del porro.',
    'Domani la rifaccio con le zucchine.',
    'Così va bene anche per i bambini.',
    'Non so se ti piace questa ricetta.',
    'Questa la usano tutti.',
    'Questa la tieni in frigo per tre giorni.',
    'Prendi il telefono, tieni questo, e parti.',
    'Poi tagli la prima parte, e la metti da parte.',
    'Butta via tutto.',
    'Questa si chiama carbonara.',
  ])('%s', (said) => {
    expect(after(said).filter(({ kind }) => kind === 'note')).toEqual([])
  })
})

describe('the closing phrase', () => {
  const ends = (said: string, heard?: string) => recording().say(said, { heard }).some(({ type }) => type === 'ended')

  test.each(['Ok, finito.', 'Okay finito!', 'Ok, ho finito.', 'OK abbiamo finito', 'Ok, finito, ok.'])('%s ends the take', (said) => {
    expect(ends(said)).toBe(true)
  })

  test('is recognised from the literal model alone', () => {
    expect(ends('Chef Vito.', 'ochei finito')).toBe(true)
  })

  test.each([
    'Ho finito la torta.', 'Ok, ho finito la torta.', 'Finito.', 'Non ho finito.', 'Ok, è finito il latte.',
  ])('%s does not', (said) => {
    expect(ends(said)).toBe(false)
  })

  test('is not judged and leaves no moment', () => {
    const r = recording()
    r.say('Ok, finito.', { slurred: { finito: { heard: 'fito', acoustic: -8 } } })
    expect(r.box).toEqual({ state: 'idle' })
    expect(r.moments).toEqual([])
  })
})
