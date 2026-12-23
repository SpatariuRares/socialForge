/** Which phrases of the take a moment is about. The agent names phrases by number, from 1. */

import type { Moment, Note, Span } from '../../../../contracts/bloopers/bloopers.ts'
import type { Heard } from '../types.ts'

/** The numbers of the phrases whose middle is inside `span`, or that hold the middle of it. */
export function phrasesIn(phrases: Heard[], [from, to]: Span): number[] {
  const inside = (at: number, start: number, end: number) => at >= start && at <= end
  return phrases.flatMap(({ start, end }, index) =>
    inside((start + end) / 2, from, to) || inside((from + to) / 2, start, end) ? [index + 1] : [],
  )
}

/** The phrases a spoken note is about: `about` is in seconds of the clip once the note has them. */
export function phrasesOfNote(phrases: Heard[], note: Note): number[] {
  if (!note.about) return []
  const shift = note.clip ? note.session[0] - note.clip[0] : 0
  return phrasesIn(phrases, [note.about[0] + shift, note.about[1] + shift])
}

/** What the author said of each phrase: the last word counts. */
export function verdicts(phrases: Heard[], moments: Moment[]): Map<number, 'keep' | 'drop'> {
  const said = new Map<number, 'keep' | 'drop'>()
  const notes = moments.filter((moment) => moment.kind === 'note').sort((a, b) => a.session[0] - b.session[0])
  for (const note of notes) {
    if (note.verdict) for (const number of phrasesOfNote(phrases, note)) said.set(number, note.verdict)
  }
  return said
}

/** Phrases in a row make one span; phrases far apart make one each. */
export function spans(phrases: Heard[], numbers: number[]): Span[] {
  const found: Span[] = []
  let last = NaN
  for (const number of [...new Set(numbers)].sort((a, b) => a - b)) {
    const { start, end } = phrases[number - 1]!
    if (number === last + 1) found.at(-1)![1] = end
    else found.push([start, end])
    last = number
  }
  return found
}
