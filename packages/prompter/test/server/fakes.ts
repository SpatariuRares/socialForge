/** Stand-ins for the parts of the prompter, driven by the test, and a page that speaks the protocol. */
import { WebSocket } from 'ws'
import type { Director, Moment } from '../../../../contracts/bloopers/bloopers.ts'
import type { ScreenParts, TakeForDirector } from '../../src/server/parts.ts'
import type { Draft, FromPage, Heard, ListenerEvents, TakeEvent, ToPage } from '../../src/types.ts'

export const draft: Draft = { id: '2026-12-23-ricetta', title: 'La ricetta del pane', folder: '/posts/2026-12-23-ricetta' }

export function heard(said: string, start = 1, end = 3): Heard {
  return { start, end, said, heard: said, words: [] }
}

export const stumble: Moment = {
  id: 1, kind: 'stumble', session: [1, 3], clip: null,
  said: 'metto il lievito nella farina', heard: 'metto il levto nela farina', words: ['lievito'],
}

export const directed: Director = {
  agent: 'claude', at: '2026-12-23T18:37:00+01:00',
  notes: [{ kind: 'redo', places: [{ session: [1, 3], clip: null }], text: 'Non si capisce quanta farina serve.' }],
}

/**
 * Every part, faked. The take answers a phrase that contains "lievito" with
 * NOT OK and a moment, "finito" with the end, any other with OK.
 */
export function fakeParts(overrides: Partial<ScreenParts> = {}) {
  const log = {
    opened: [] as Draft[],
    saved: [] as Moment[],
    directors: [] as Director[],
    samples: [] as number[],
    /** What the listener was given. */
    heard: [] as number[],
    ticks: [] as number[],
    asked: [] as TakeForDirector[],
    closed: { store: 0, listener: 0 },
  }
  const listener = {
    events: undefined as unknown as ListenerEvents,
    /** A phrase the listener is still working on: delivered by `flush`. */
    pending: null as Heard | null,
  }
  const parts: ScreenParts = {
    drafts: () => ({ folder: '/posts', drafts: [draft] }),
    openSession(opened) {
      log.opened.push(opened)
      return {
        save: (moment) => void log.saved.push(moment),
        saveDirector: (director) => void log.directors.push(director),
        audio: (samples) => void samples.forEach((sample) => log.samples.push(sample)),
        close: () => void log.closed.store++,
      }
    },
    createTake() {
      const moments: Moment[] = []
      return {
        speaking: (speaking): TakeEvent[] => (speaking ? [{ type: 'box', box: { state: 'speaking' } }] : []),
        pace: (words, seconds): TakeEvent[] => [{ type: 'pace', wordsPerSecond: words / seconds, band: 'calm' }],
        phrase({ said }): TakeEvent[] {
          if (said.includes('finito')) return [{ type: 'ended' }]
          if (!said.includes('lievito')) return [{ type: 'box', box: { state: 'ok' } }]
          moments.push(stumble)
          return [
            { type: 'box', box: { state: 'not-ok', words: ['lievito'], from: 'metto il' } },
            { type: 'moment', moment: stumble },
          ]
        },
        tick(at) {
          log.ticks.push(at)
          return []
        },
        moments: () => moments,
      }
    },
    createListener(events, loading) {
      listener.events = events
      loading('modello', 1, 2)
      return {
        feed: (samples) => void samples.forEach((sample) => log.heard.push(sample)),
        async flush() {
          if (listener.pending) events.phrase(listener.pending)
        },
        async close() {
          log.closed.listener++
        },
      }
    },
    director: {
      agent: 'Claude Code',
      async direct(input) {
        log.asked.push(input)
        return directed
      },
    },
    ...overrides,
  }
  return { parts, log, listener }
}

export interface FakePage {
  socket: WebSocket
  received: ToPage[]
  say(message: FromPage): void
  hear(samples: number[]): void
  /** The next message of this type that no earlier call returned. */
  next<T extends ToPage['type']>(type: T): Promise<Extract<ToPage, { type: T }>>
}

export async function openPage(url: string, headers: Record<string, string> = {}): Promise<FakePage> {
  const { host, origin } = new URL(url)
  const socket = new WebSocket(`ws://${host}/listen`, { headers: { origin, ...headers } })
  const received: ToPage[] = []
  const unread: ToPage[] = []
  let wake = () => {}
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ToPage
    received.push(message)
    unread.push(message)
    wake()
  })
  await new Promise<void>((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  return {
    socket,
    received,
    say: (message) => socket.send(JSON.stringify(message)),
    hear(samples) {
      const bytes = Buffer.alloc(samples.length * 2)
      samples.forEach((sample, index) => bytes.writeInt16LE(sample * 32_768, index * 2))
      socket.send(bytes)
    },
    async next(type) {
      for (;;) {
        const index = unread.findIndex((message) => message.type === type)
        if (index >= 0) return unread.splice(index, 1)[0] as never
        await new Promise<void>((resolve) => (wake = resolve))
      }
    },
  }
}
