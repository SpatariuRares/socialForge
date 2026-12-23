import { KNOWN_WORDS } from './known-words.ts'

export interface TakeSettings {
  /** Names and terms that never turn the box red. Entries may have more than one word. */
  knownWords: string[]
  /** Words per second up to which the pace is calm. */
  calmUpTo: number
  /** Words per second up to which the pace is brisk; above it is too fast. */
  briskUpTo: number
  /** The badness from which a word is doubtful: -acoustic + unsure * (1 - confidence) + unlike * (1 - similarity). */
  doubtfulFrom: number
  unsure: number
  unlike: number
}

/**
 * The three numbers of the badness come from one take, scored with another
 * context model: a starting point to calibrate, not a measure.
 */
export const DEFAULT_SETTINGS: TakeSettings = {
  knownWords: KNOWN_WORDS,
  calmUpTo: 3.5,
  briskUpTo: 4.5,
  doubtfulFrom: 3,
  unsure: 2,
  unlike: 2,
}
