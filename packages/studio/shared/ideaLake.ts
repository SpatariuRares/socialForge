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
  /** The ids of the posts the idea links, `reelforge` (see `IdeaDetails.posts`); absent when none. */
  posts?: string[]
  /** The note's version as the board read it: a drop sends it back, refused when the note changed since. */
  version?: string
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
  /**
   * The ids of the posts the idea links, from `reelforge` (one id or a list,
   * a `[[wikilink]]` read as the folder it names): the post id of a ReelForge
   * folder, without its `YYYY-MM-DD-` date (`mazda-aria`), in the note's order;
   * absent when none.
   */
  posts?: string[]
}

/**
 * The fields of an idea a save may change; a field left out is kept, an empty
 * one removed. `section`, one of the board's sections, moves the note to that
 * section's folder, rewriting every wikilink to it.
 */
export type IdeaFields = Partial<Pick<IdeaDetails, 'format' | 'source' | 'priority' | 'hook'> & { section: string }>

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
  code: 'changed-outside-studio' | 'not-found' | 'invalid' | 'not-configured' | IdeaCaptureRefusal | IdeaMoveRefusal | IdeaScriptRefusal
  error: string
}

/**
 * Why moving an idea to Script, or moving its script note (To shoot, Scheduled,
 * Published), was refused: its format's template, or the folder the script
 * note goes to, is not set, not there, or outside the vault; or the script
 * note the idea's `copione` links is not there (`missing-script`). Nothing
 * changed on disk.
 */
export type IdeaScriptRefusal = 'missing-template' | 'missing-folder' | 'missing-script'

/**
 * Why a rename or a move of a note was refused (`name-collision` too): the
 * profile has no vault root holding its ideas folder, so the links to the
 * note could not be rewritten (`no-vault`), a note to write or rewrite is in
 * a folder Studio cannot write, or applying failed and was undone. Either way
 * nothing changed on disk.
 */
export type IdeaMoveRefusal = 'no-vault' | 'not-writable' | 'failed'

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

/**
 * A post an idea can link, from `GET /api/ideas/post-choices` (`{ posts }`):
 * a post folder on the profile's calendar, or a candidate, as Publishing
 * lists them. Studio never creates a post folder from an idea.
 */
export interface PostChoice {
  /** The post id of its ReelForge folder, without the date: what `reelforge` holds. */
  id: string
  name: string
  /** The day of a post on the calendar. */
  date?: string
  /** An undated post folder, or a post a brief or a batch plan names. */
  candidate?: true
}

/** What `PUT /api/ideas/links` sends: every post the idea links, in order; it answers the saved `IdeaDetails`, or an `IdeaRefusal`. */
export interface IdeaLinksUpdate {
  path: string
  /** The version the panel read. */
  version: string
  /** The post ids; an empty list removes `reelforge`. A post not yet linked must be one of the choices. */
  posts: string[]
}
