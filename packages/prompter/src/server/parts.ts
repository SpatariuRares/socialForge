/** What the screen needs from the other parts, handed to it so that it runs without them. */
import type { Director, Moment } from '../../../../contracts/bloopers/bloopers.ts'
import type { Draft, Heard, Listener, ListenerEvents, TakeEvent } from '../types.ts'

/** One recording session on disk. */
export interface SessionStore {
  /** Adds a moment, or replaces the one with the same id. */
  save(moment: Moment): Promise<void> | void
  /** Works after `close` too: the director answers once the take has ended. */
  saveDirector(director: Director): Promise<void> | void
  audio(samples: Float32Array): Promise<void> | void
  close(): Promise<void> | void
}

/** The judgement of one take. Every `at` is in seconds of the session. */
export interface Take {
  speaking(speaking: boolean, at: number): TakeEvent[]
  pace(words: number, seconds: number, at: number): TakeEvent[]
  phrase(heard: Heard): TakeEvent[]
  /** Called with every piece of audio, about ten times a second. */
  tick(at: number): TakeEvent[]
  moments(): Moment[]
}

/** What the director reads. */
export interface TakeForDirector {
  /** Null in a trial. */
  draft: Draft | null
  phrases: Heard[]
  moments: Moment[]
}

export interface DirectorAgent {
  /** The name shown on the page. */
  agent: string
  direct(input: TakeForDirector): Promise<Director>
}

export type Loading = (what: string, done: number, total: number) => void

export interface ScreenParts {
  drafts(): Promise<Draft[]> | Draft[]
  openSession(draft: Draft, startedAt: Date): Promise<SessionStore> | SessionStore
  createTake(): Take
  /** Resolves when the models are ready to listen; reports how far they are meanwhile. */
  createListener(events: ListenerEvents, loading: Loading): Promise<Listener> | Listener
  /** Null when no agent is configured. */
  director: DirectorAgent | null
}
