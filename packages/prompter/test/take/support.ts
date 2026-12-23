// Builds what the listener delivers, from invented phrases, and plays it to a take.
import { createTake, type TakeSettings } from '../../src/take/index.ts'
import type { Box, Heard, HeardWord, TakeEvent } from '../../src/types.ts'

export interface Said {
  /** What the literal model wrote for the words it got wrong, and how badly they match. */
  slurred?: Record<string, { heard: string; acoustic: number; confidence?: number | null }>
  /** The literal model's whole text, when it is not the sum of its words. */
  heard?: string
  confidence?: number | null
  /** Seconds of silence before the phrase. */
  after?: number
}

const letters = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}' ]/gu, '')

/** A phrase at the usual pace, three words per second. */
export function heard(said: string, start: number, { slurred = {}, heard: literal, confidence = 0.95 }: Said = {}): Heard {
  const words = said.split(/\s+/).filter(Boolean).map((word, i): HeardWord => {
    const bad = slurred[letters(word)]
    return {
      word,
      start: start + i / 3,
      end: start + (i + 0.9) / 3,
      acoustic: bad?.acoustic ?? -0.1,
      confidence: bad?.confidence === undefined ? confidence : bad.confidence,
      heard: bad?.heard ?? letters(word),
    }
  })
  return {
    start,
    end: words.at(-1)?.end ?? start + 0.5,
    said,
    heard: literal ?? words.map((word) => word.heard).join(' '),
    words,
  }
}

/** "familiare" swallowed, as the literal model writes it. */
export const swallowed: Said['slurred'] = { familiare: { heard: 'fam', acoustic: -2.4, confidence: 0.6 } }

export function recording(settings?: Partial<TakeSettings>) {
  const take = createTake(settings)
  let clock = 0
  let box: Box = { state: 'idle' }
  let reminder = false
  const keep = (events: TakeEvent[]) => {
    for (const event of events) {
      if (event.type === 'box') box = event.box
      if (event.type === 'reminder') reminder = event.shown
    }
    return events
  }
  return {
    take,
    /** For tests that need phrases without a word in common. */
    spoken: 0,
    /** The author says a phrase and pauses: every event it brings. */
    say(said: string, how: Said = {}) {
      const phrase = heard(said, clock + (how.after ?? 0.5), how)
      clock = phrase.end
      return [
        ...keep(take.speaking(true, phrase.start)),
        ...keep(take.speaking(false, phrase.end)),
        ...keep(take.phrase(phrase)),
      ]
    },
    /** The author keeps silent, while the clock ticks once a second. */
    wait(seconds: number) {
      for (let i = 0; i < seconds; i++) keep(take.tick(++clock))
    },
    speak: () => keep(take.speaking(true, (clock += 0.5))),
    get box() { return box },
    get reminder() { return reminder },
    get moments() { return take.moments() },
  }
}
