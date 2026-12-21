import type { IdeaStage } from './ideaStages'

/**
 * The Idea Lake of a profile as `GET /api/ideas` serves it: every idea of
 * its ideas source, read from the vault notes (ADR 0001), or why there is
 * none to read.
 */
export type IdeaLakeData = IdeaLakeBoard | IdeaLakeUnconfigured

/** One idea, as a card of the board shows it. */
export interface IdeaCard {
  /** The note's path below the ideas source, `/`-separated, with `.md`: its id. */
  path: string
  /** The note's name without its stage prefix (`Idea - `, `Bozza - `). */
  title: string
  /** The folder of the ideas source that holds it; none for a note at its root. */
  section?: string
  stage: IdeaStage
  /** The proposed format, `formato_proposto` (Reel, Carosello…). */
  format?: string
  /** `subito` when the note says so (`priorità`, or `priorita` without the accent); absent otherwise. */
  priority?: 'subito'
  /** `gancio`, else the first paragraph below the title that is all bold (`**…**`). */
  hook?: string
  /** When to pick an idea On hold up again, `riprendere_se`. */
  resumeIf?: string
  /** Why a Discarded idea was rejected, `motivo`. */
  reason?: string
}

export interface IdeaLakeBoard {
  configured: true
  /** Every stage, with its vault value and its English label, the flow first. */
  stages: { value: IdeaStage; label: string }[]
  /** The sections that hold at least one idea, in name order. */
  sections: string[]
  /** The ideas, in path order. */
  ideas: IdeaCard[]
  /** Idea notes Studio cannot read (an unclosed frontmatter, an unknown stage), with the reason. */
  problems: { path: string; reason: string }[]
}

export interface IdeaLakeUnconfigured {
  configured: false
  /** What to set and where, for the owner. */
  reason: string
}
