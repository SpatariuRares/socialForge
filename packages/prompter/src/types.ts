/** What the parts of the prompter hand to each other. Times are seconds from the session's start. */

import type { Director, DirectorNote, Moment } from '../../../contracts/bloopers/bloopers.ts'
import type { Problem } from './problem.ts'

/** Every engine takes mono samples at this rate, from -1 to 1. */
export const SAMPLE_RATE = 16_000

/** One word of the context model, laid on what the literal model heard. */
export interface HeardWord {
  word: string
  start: number
  end: number
  /** How well the sounds match the word: 0 is a perfect match, lower is worse (mean log ratio per letter). */
  acoustic: number
  /** The context model's own confidence, 0 to 1; null when it gives none. */
  confidence: number | null
  /** The letters the literal model wrote where the word is. */
  heard: string
}

/** A phrase, from one pause to the next, as both models heard it. */
export interface Heard {
  start: number
  end: number
  /** The context model's text. */
  said: string
  /** The literal model's text. */
  heard: string
  words: HeardWord[]
}

/** Speech engine (src/engine). `feed` never blocks. */
export interface Listener {
  feed(samples: Float32Array): void
  /** Ends the phrase in progress and resolves once every phrase has been delivered. */
  flush(): Promise<void>
  close(): Promise<void>
}

export interface ListenerEvents {
  /** The author started (true) or stopped (false) speaking. */
  speaking(speaking: boolean, at: number): void
  /** While the author speaks, about every two seconds: words counted in the last `seconds`. */
  pace(words: number, seconds: number, at: number): void
  /** At the pause that closes a phrase. */
  phrase(heard: Heard): void
  error(problem: Problem): void
}

export type Band = 'calm' | 'brisk' | 'fast'

export type Box =
  | { state: 'idle' }
  | { state: 'speaking' }
  | { state: 'ok' }
  /** `from`: the first words of the phrase, where to start again. */
  | { state: 'not-ok'; words: string[]; from: string }

/** What the take (src/take, no input or output of its own) answers to each event of the listener. */
export type TakeEvent =
  | { type: 'box'; box: Box }
  | { type: 'pace'; wordsPerSecond: number; band: Band }
  | { type: 'reminder'; shown: boolean }
  /** A new moment, or a known one that changed (same id). */
  | { type: 'moment'; moment: Moment }
  /** The author said the closing phrase. */
  | { type: 'ended' }

/** The judgement of one take (src/take). Every `at` is in seconds of the session. */
export interface Take {
  /** The author started or stopped speaking. */
  speaking(speaking: boolean, at: number): TakeEvent[]
  pace(words: number, seconds: number, at: number): TakeEvent[]
  phrase(heard: Heard): TakeEvent[]
  /** Called with every piece of audio, for what depends on time alone. */
  tick(at: number): TakeEvent[]
  /** Every moment so far, in the order it was first seen. */
  moments(): Moment[]
}

/** One take on disk (src/store). Each function throws when it cannot write. */
export interface SessionStore {
  /** Writes a new moment, or the new version of a known one (same id). */
  save(moment: Moment): void
  /** Works after `close` too: the director answers once the take has ended. */
  saveDirector(director: Director): void
  audio(samples: Float32Array): void
  close(): void
}

export interface Draft {
  /** The name of the post folder. */
  id: string
  title: string
  /** Absolute path of the post folder. */
  folder: string
}

export interface Drafts {
  /** Where they were looked for; null without a content folder. */
  folder: string | null
  drafts: Draft[]
}

/** Page to server, as JSON text. The microphone goes as binary messages: 16-bit little-endian mono at SAMPLE_RATE. */
export type FromPage =
  /** `draft` null: a trial, nothing is saved. */
  | { type: 'start'; draft: string | null; director: boolean }
  | { type: 'end' }

/** Server to page, as JSON text. */
export type ToPage =
  | { type: 'ready'; folder: string | null; drafts: { id: string; title: string }[]; agent: string | null }
  | { type: 'loading'; what: string; done: number; total: number }
  | { type: 'started'; saving: string | null }
  | Exclude<TakeEvent, { type: 'ended' }>
  /** The director is reading the take. */
  | { type: 'directing'; agent: string }
  | { type: 'director'; notes: DirectorNote[] }
  /** The microphone gave nothing for these seconds: silence was put in their place. */
  | { type: 'gap'; seconds: number }
  /** `unsaved`: how many of the moments could not be written in the draft. */
  | { type: 'finished'; moments: Moment[]; unsaved: number }
  | { type: 'error'; message: string }
