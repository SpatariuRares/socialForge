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

/**
 * One idea as the details panel edits it, from `GET /api/ideas/note?path=`:
 * the fields Studio edits (empty when the note has none), its Markdown body
 * and the version a save sends back.
 */
export interface IdeaDetails {
  path: string
  title: string
  section?: string
  stage: IdeaStage
  /** `formato_proposto`. */
  format: string
  /** `fonte`; a list is shown joined by commas. */
  source: string
  /** `priorità` (or `priorita`): `subito`, or empty. */
  priority: 'subito' | ''
  /** `gancio`. */
  hook: string
  /** The Markdown below the frontmatter, as written. */
  body: string
  /** The note's version: a save is refused when the note no longer has it. */
  version: string
  /** The `obsidian://` link that opens the note, when the profile's vault root holds its ideas folder. */
  obsidian?: string
}

/** The fields of an idea a save may change; a field left out is kept, an empty one removed. */
export type IdeaFields = Partial<Pick<IdeaDetails, 'format' | 'source' | 'priority' | 'hook'>>

/** What `PUT /api/ideas/note` sends; it answers the saved `IdeaDetails`, or an `IdeaRefusal`. */
export interface IdeaUpdate {
  path: string
  /** The version the panel read. */
  version: string
  fields?: IdeaFields
  /** The new Markdown body; the note's own when absent. */
  body?: string
}

/** Why the server did not save: the code says what kind, the error says it for the owner. */
export interface IdeaRefusal {
  code: 'changed-outside-studio' | 'not-found' | 'invalid' | 'not-configured' | IdeaCaptureRefusal
  error: string
}

/**
 * What `POST /api/ideas/stage` sends to move an idea to another stage; it
 * answers the moved `IdeaDetails`, or an `IdeaRefusal` (409 when the note
 * changed outside Studio, 400 when an answer the change asks is missing).
 */
export interface IdeaStageChange {
  path: string
  /** The version of the note as read. */
  version: string
  /** The stage to move to, as the vault writes it (`IdeaStage`). */
  stage: string
  /** The answers to what the change asks (`stageQuestions`), by question id. */
  answers?: Record<string, string>
}

/**
 * What `POST /api/ideas` sends to capture a new idea: it creates
 * `Idea - <title>.md` in the section's folder, at stage Idea with its format
 * still to decide, and answers 201 with its `IdeaDetails`, or an `IdeaRefusal`.
 */
export interface IdeaCapture {
  /** The idea's title, the note's name after `Idea - `. */
  title: string
  /** One of the board's sections. */
  section: string
  /** `formato_proposto`. */
  format?: string
  /** `fonte`. */
  source?: string
  /** `gancio`. */
  hook?: string
}

/** Why a capture was refused: an idea of that title is already in the section, or the section is not one of the board's. */
export type IdeaCaptureRefusal = 'name-collision' | 'unknown-section'
