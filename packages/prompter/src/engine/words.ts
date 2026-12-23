/** What the context model answers, and its words. */

import type { ContextWord } from './align.ts'

export interface ContextAnswer {
  text: string
  /** Pieces of words: a piece that starts with a space starts a word. The other lists have one entry per piece. */
  tokens: string[]
  timestamps: number[]
  durations: number[]
  logProbs: number[]
}

/** The confidence of a word is that of its letters: a doubt about the full stop after it says nothing on how it was said. */
export function wordsOf({ tokens, timestamps, durations, logProbs }: ContextAnswer): ContextWord[] {
  const groups: number[][] = []
  tokens.forEach((token, index) => {
    if (groups.length === 0 || token.startsWith(' ')) groups.push([])
    groups.at(-1)!.push(index)
  })
  return groups.map((pieces) => {
    const letters = pieces.filter((index) => /[\p{L}\p{N}]/u.test(tokens[index]!))
    const scores = (letters.length > 0 ? letters : pieces).flatMap((index) => logProbs[index] ?? [])
    const last = pieces.at(-1)!
    return {
      word: pieces.map((index) => tokens[index]).join('').trim(),
      start: timestamps[pieces[0]!] ?? 0,
      end: (timestamps[last] ?? 0) + (durations[last] ?? 0),
      confidence: scores.length > 0 ? Math.exp(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null,
    }
  })
}
