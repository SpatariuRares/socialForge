/** `bloopers.json`, beside the post: what happened while its takes were recorded. */

export const BLOOPERS_FILE = 'bloopers.json'
export const SCHEMA_VERSION = 1

/** From and to, in seconds. */
export type Span = [number, number]

interface Placed {
  /** In seconds of the recording session on the computer. */
  session: Span
  /** In seconds of the phone's clip; null until `prompter align` has run. */
  clip: Span | null
}

/** Words that were probably swallowed: a suspicion, never a verdict. */
export interface Stumble extends Placed {
  id: number
  kind: 'stumble'
  /** The best guess of the intended words. */
  said: string
  /** What the literal model wrote. */
  heard: string
  words: string[]
  /** The id of the repetition that came out well. */
  repeated_by?: number
}

/** A phrase said again. */
export interface Repetition extends Placed {
  id: number
  kind: 'repetition'
  said: string
}

/** What the author said about the take, aloud. It wins over everything else in the file. */
export interface Note extends Placed {
  id: number
  kind: 'note'
  said: string
  verdict: 'keep' | 'drop' | null
  /** The phrase the note is about: seconds of the clip, or of the session while `clip` is null. */
  about: Span | null
}

export type Moment = Stumble | Repetition | Note

export interface DirectorNote extends Placed {
  kind: 'keep' | 'redo' | 'decide' | 'blooper'
  text: string
}

export interface Director {
  agent: string
  /** ISO 8601 with an offset. */
  at: string
  /** The most important first. */
  notes: DirectorNote[]
}

export interface Session {
  /** When it started: ISO 8601 with an offset. */
  id: string
  /** The file name of the phone's clip; null until `prompter align` has run. */
  clip: string | null
  moments: Moment[]
  /** Null when the director is off. */
  director: Director | null
}

export interface Bloopers {
  schema_version: typeof SCHEMA_VERSION
  sessions: Session[]
}
