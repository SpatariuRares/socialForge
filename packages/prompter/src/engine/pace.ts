/** Decides which piece of the speech in progress to count the words of, and adds the last pieces up. Positions are samples. */

import { SAMPLE_RATE } from '../types.ts'
import { type Alphabet, type Sounds, written } from './align.ts'

const EVERY = 2 * SAMPLE_RATE
const SPAN = 4 * SAMPLE_RATE

/** A word split between two pieces counts twice, about as often as the literal model writes two words as one. */
export function countWords(sounds: Sounds, alphabet: Alphabet): number {
  return written(sounds, alphabet).split(' ').filter((word) => /\p{L}/u.test(word)).length
}

export function paceMeter() {
  let asked = 0
  let pieces: { from: number; to: number; words: number }[] = []

  return {
    /**
     * The piece to count now, or null when it is too early. Each piece is decoded once and is two
     * seconds long: it is ready before the pause that closes the phrase is over, so the phrase does not wait.
     */
    next(now: number, phraseStart: number): { from: number; to: number } | null {
      if (now - asked < EVERY) return null
      const from = Math.max(asked, now - 1.25 * EVERY, asked < phraseStart ? phraseStart : 0)
      if (now - from < EVERY / 2) return null
      asked = now
      return { from, to: now }
    },
    /** The words of the last seconds, once those of a new piece are known. */
    add(piece: { from: number; to: number }, words: number): { words: number; seconds: number } {
      pieces = [...pieces.filter(({ from }) => from >= piece.to - 1.1 * SPAN), { ...piece, words }]
      return {
        words: pieces.reduce((sum, { words }) => sum + words, 0),
        seconds: pieces.reduce((sum, { from, to }) => sum + to - from, 0) / SAMPLE_RATE,
      }
    },
  }
}
