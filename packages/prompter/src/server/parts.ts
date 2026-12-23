/** What the screen needs from the other parts, handed to it so that it runs without them. */
import type { Director, Moment } from '../../../../contracts/bloopers/bloopers.ts'
import type { Draft, Heard, Listener, ListenerEvents, SessionStore, Take } from '../types.ts'

/** What the director reads. */
export interface TakeForDirector {
  /** Null in a trial. */
  draft: Draft | null
  phrases: Heard[]
  moments: Moment[]
}

interface DirectorAgent {
  /** The name shown on the page. */
  agent: string
  direct(input: TakeForDirector): Promise<Director>
}

export type Loading = (what: string, done: number, total: number) => void

export interface ScreenParts {
  drafts(): Promise<Draft[]> | Draft[]
  openSession(draft: Draft, startedAt: Date): SessionStore
  createTake(): Take
  /** Resolves when the models are ready to listen; reports how far they are meanwhile. */
  createListener(events: ListenerEvents, loading: Loading): Promise<Listener> | Listener
  /** Null when no agent is configured. */
  director: DirectorAgent | null
}
