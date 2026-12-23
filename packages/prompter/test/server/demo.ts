/**
 * The screen without models: an invented take, played in a loop while the page
 * records. `npx tsx test/server/demo.ts [port]`, then open the address.
 */
import { setTimeout as wait } from 'node:timers/promises'
import type { Moment } from '../../../../contracts/bloopers/bloopers.ts'
import type { ScreenParts } from '../../src/server/parts.ts'
import { startServer } from '../../src/server/server.ts'
import type { TakeEvent } from '../../src/types.ts'

const LOOP = 34

function script(offset: number, id: number): [at: number, event: TakeEvent][] {
  const stumble: Moment = {
    id, kind: 'stumble', session: [offset + 7, offset + 10], clip: null,
    said: 'poi aggiungo il lievito madre rinfrescato', heard: 'poi agiungo il levto madre rifrescato', words: ['lievito', 'rinfrescato'],
  }
  const repetition: Moment = { id: id + 1, kind: 'repetition', session: [offset + 13, offset + 16], clip: null, said: 'poi aggiungo il lievito madre rinfrescato' }
  const note: Moment = { id: id + 2, kind: 'note', session: [offset + 18, offset + 20], clip: null, said: 'questa è andata bene, tienila', verdict: 'keep', about: { session: [offset + 13, offset + 16], clip: null } }
  const speaking: TakeEvent = { type: 'box', box: { state: 'speaking' } }
  const ok: TakeEvent = { type: 'box', box: { state: 'ok' } }
  return [
    [1, speaking],
    [2, { type: 'pace', wordsPerSecond: 3.1, band: 'calm' }],
    [4, ok],
    [7, speaking],
    [8, { type: 'pace', wordsPerSecond: 4.2, band: 'brisk' }],
    [10, { type: 'box', box: { state: 'not-ok', words: ['lievito', 'rinfrescato'], from: 'poi aggiungo il' } }],
    [10, { type: 'moment', moment: stumble }],
    [13, speaking],
    [14, { type: 'pace', wordsPerSecond: 3.3, band: 'calm' }],
    [16, ok],
    [16, { type: 'moment', moment: repetition }],
    [16, { type: 'moment', moment: { ...stumble, repeated_by: id + 1 } }],
    [16.5, { type: 'reminder', shown: true }],
    [18, { type: 'reminder', shown: false }],
    [18, speaking],
    [20, { type: 'box', box: { state: 'idle' } }],
    [20, { type: 'moment', moment: note }],
    [22, speaking],
    [23, { type: 'pace', wordsPerSecond: 5.4, band: 'fast' }],
    [27, { type: 'box', box: { state: 'not-ok', words: ['impastatrice', 'idratazione', 'temperatura', 'controllata'], from: 'l’impastatrice lavora' } }],
    [28, { type: 'reminder', shown: true }],
    [31, { type: 'reminder', shown: false }],
  ]
}

const parts: ScreenParts = {
  drafts: () => ({ folder: '/posts', drafts: [
    { id: '2026-12-23-pane', title: 'Il pane con il lievito madre', folder: '/posts/2026-12-23-pane' },
    { id: '2026-12-28-focaccia', title: 'La focaccia in teglia', folder: '/posts/2026-12-28-focaccia' },
  ] }),
  openSession: () => ({ save() {}, saveDirector() {}, audio() {}, close() {} }),
  createTake() {
    const moments = new Map<number, Moment>()
    let loops = 0
    let ahead = script(0, 1)
    return {
      speaking: () => [],
      pace: () => [],
      phrase: () => [],
      tick(at) {
        if (ahead.length === 0) ahead = script(++loops * LOOP, 1 + loops * 3)
        const now = ahead.filter(([when]) => when + loops * LOOP <= at)
        ahead = ahead.slice(now.length)
        const events = now.map(([, event]) => event)
        for (const event of events) if (event.type === 'moment') moments.set(event.moment.id, event.moment)
        return events
      },
      moments: () => [...moments.values()],
    }
  },
  async createListener(_, loading) {
    for (let done = 0; done <= 10; done++) {
      loading('modello del contesto', done, 10)
      await wait(100)
    }
    return { feed() {}, flush: () => wait(500), async close() {} }
  },
  director: {
    agent: 'Claude Code',
    async direct() {
      await wait(3_000)
      return {
        agent: 'claude',
        at: new Date().toISOString(),
        notes: [
          { kind: 'redo', places: [{ session: [27, 31], clip: null }], text: 'La temperatura dell’acqua non si capisce, ed è il punto del video: ridilla con calma.' },
          { kind: 'decide', places: [{ session: [1, 4], clip: null }, { session: [22, 24], clip: null }], text: 'Prima dici 70% di idratazione, poi 75%. Scegli quale tenere.' },
          { kind: 'keep', places: [{ session: [13, 16], clip: null }], text: 'La seconda volta la frase del lievito è chiara e ha un bel ritmo.' },
          { kind: 'blooper', places: [{ session: [7, 10], clip: null }], text: 'Il «levto» madre fa sorridere: buono per i blooper.' },
          { kind: 'keep', places: [{ session: [1, 4], clip: null }], text: 'L’apertura va dritta al punto.' },
        ],
      }
    },
  },
}

const { url, close } = await startServer(parts, { port: Number(process.argv[2] ?? 4330) })
console.log(`Demo at ${url} (Ctrl+C to stop)`)
process.once('SIGINT', () => void close())
