import { expect, test } from 'vitest'
import type { Note } from '../../../../contracts/bloopers/bloopers.ts'
import { findDirector } from '../../src/director/director.ts'
import { fake, prints, take } from './fake.ts'

const GOOD = { notes: [{ kind: 'redo', phrases: [2], text: 'La parola farina non si capisce.' }] }
const NOTE = { kind: 'redo', session: [5, 8.5], clip: null, text: 'La parola farina non si capisce.' }

async function direct(body: string, input = take(), timeout?: number) {
  const director = await findDirector({ agent: fake(body).command, ...(timeout ? { timeout } : {}) })
  return director!.direct(input)
}

test('no director when no agent is chosen', async () => {
  expect(await findDirector({ agent: null })).toBeNull()
})

test('the notes of the agent get the times of the phrases they name', async () => {
  const director = await direct(prints(GOOD))
  expect(director.notes).toEqual([NOTE])
  expect(director.at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/)
})

test.each([
  ['inside a code fence', '```json\n' + JSON.stringify(GOOD, null, 2) + '\n```\n'],
  ['inside a code fence after a line of text', 'Ecco le note:\n\n```\n' + JSON.stringify(GOOD) + '\n```'],
  ['inside the wrapper of Claude Code', { type: 'result', subtype: 'success', is_error: false, result: JSON.stringify(GOOD), session_id: 'x' }],
  ['fenced inside a wrapper', { is_error: false, result: '```json\n' + JSON.stringify(GOOD) + '\n```' }],
  ['inside the wrapper of Agy', { conversation_id: 'x', status: 'SUCCESS', response: JSON.stringify(GOOD), num_turns: 1 }],
  [
    'inside the last event of Agy',
    [{ event: 'init' }, { event: 'result', result: { status: 'SUCCESS', response: JSON.stringify(GOOD) } }].map((line) => JSON.stringify(line)).join('\n') + '\n',
  ],
])('reads the answer %s', async (_where, answer) => {
  expect((await direct(prints(answer))).notes).toEqual([NOTE])
})

test('no notes is an answer', async () => {
  expect((await direct(prints({ notes: [] }))).notes).toEqual([])
})

const note = (changes: object) => ({ notes: [{ ...GOOD.notes[0], ...changes }] })

test.each([
  ['a kind that does not exist', note({ kind: 'cut' })],
  ['no phrase', note({ phrases: [] })],
  ['a phrase that is not a number', note({ phrases: ['2'] })],
  ['an empty text', note({ text: ' ' })],
  ['a text too long for a line', note({ text: 'a'.repeat(300) })],
  ['times of its own', note({ session: [1, 2] })],
  ['more than the notes', { ...GOOD, summary: 'bene' }],
  ['a list', GOOD.notes],
  ['broken JSON', '{"notes": ['],
  ['prose', 'Il video funziona, terrei tutto.'],
  ['nothing', ''],
])('refuses an answer with %s', async (_what, answer) => {
  await expect(direct(prints(answer))).rejects.toMatchObject({
    name: 'DirectorError',
    message: 'Il comando node ha risposto in una forma che non si può leggere.',
  })
})

test('drops the notes on phrases that do not exist', async () => {
  const invented = [7, 0].map((number) => ({ kind: 'keep', phrases: [1, number], text: 'Inventata.' }))
  expect((await direct(prints({ notes: [...invented, ...GOOD.notes] }))).notes).toEqual([NOTE])
})

test('keeps the first eight notes', async () => {
  const notes = Array.from({ length: 10 }, (_, index) => ({ ...GOOD.notes[0], text: `Nota ${index + 1}.` }))
  expect((await direct(prints({ notes }))).notes.map(({ text }) => text)).toEqual(
    ['Nota 1.', 'Nota 2.', 'Nota 3.', 'Nota 4.', 'Nota 5.', 'Nota 6.', 'Nota 7.', 'Nota 8.'])
})

test('phrases in a row are one span, phrases far apart are one note each', async () => {
  const notes = [
    { kind: 'keep', phrases: [2, 1], text: 'Bene l\'inizio.' },
    { kind: 'decide', phrases: [5, 6], text: 'Duecento o centottanta gradi?' },
    { kind: 'decide', phrases: [6, 1], text: 'Tre trucchi, ma ne dici due.' },
  ]
  expect((await direct(prints({ notes }))).notes.map(({ session, text }) => [session, text])).toEqual([
    [[1.2, 8.5], 'Bene l\'inizio.'],
    [[20, 63], 'Duecento o centottanta gradi?'],
    [[1.2, 4], 'Tre trucchi, ma ne dici due.'],
    [[60, 63], 'Tre trucchi, ma ne dici due.'],
  ])
})

test('an empty take asks nothing', async () => {
  const agent = fake(prints(GOOD))
  const director = await findDirector({ agent: agent.command })
  expect((await director!.direct(take({ phrases: [] }))).notes).toEqual([])
  expect(agent.calls()).toEqual([])
})

const spoken = (verdict: Note['verdict'], changes: Partial<Note> = {}): Note => ({
  id: 1, kind: 'note', session: [13, 14.4], clip: null, said: 'nota', verdict, about: [9.1, 12], ...changes,
})

test.each([
  ['keep', ['keep', 'decide']],
  ['drop', ['redo', 'decide', 'blooper']],
  [null, ['keep', 'redo', 'decide', 'blooper']],
] as const)('a spoken note (%s) wins over the notes against it', async (verdict, left) => {
  const notes = ['keep', 'redo', 'decide', 'blooper'].map((kind) => ({ kind, phrases: [3], text: 'Nota.' }))
  const director = await direct(prints({ notes }), take({ moments: [spoken(verdict)] }))
  expect(director.notes.map(({ kind }) => kind)).toEqual(left)
})

test('a spoken note already in the times of the clip still finds its phrase', async () => {
  const moments = [spoken('keep', { clip: [3, 4.4], about: [-0.9, 2] })]
  expect((await direct(prints({ notes: [{ kind: 'redo', phrases: [3], text: 'Nota.' }] }), take({ moments }))).notes).toEqual([])
})

test('the last spoken note on a phrase counts', async () => {
  const moments = [spoken('keep'), spoken('drop', { id: 2, session: [15, 16] })]
  const notes = ['keep', 'redo'].map((kind) => ({ kind, phrases: [3], text: 'Nota.' }))
  expect((await direct(prints({ notes }), take({ moments }))).notes.map(({ kind }) => kind)).toEqual(['redo'])
})
