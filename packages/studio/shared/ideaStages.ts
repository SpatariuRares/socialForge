/**
 * The stages of an idea, as the vault writes them in `stato` (Italian, kept
 * as is so the vault and its Dataview indexes keep working), with the English
 * label Studio shows. The flow first, then the two stages apart from it.
 */
export const IDEA_STAGES = [
  { value: 'Idea', label: 'Idea' },
  { value: 'Bozza', label: 'Outline' },
  { value: 'Copione', label: 'Script' },
  { value: 'Da girare', label: 'To shoot' },
  { value: 'Programmato', label: 'Scheduled' },
  { value: 'Pubblicato', label: 'Published' },
  { value: 'In attesa di novità', label: 'On hold' },
  { value: 'Scartata', label: 'Discarded' },
] as const

/** A stage as the vault writes it. */
export type IdeaStage = (typeof IDEA_STAGES)[number]['value']

export function isIdeaStage(value: string): value is IdeaStage {
  return IDEA_STAGES.some((stage) => stage.value === value)
}

/** The English label of a stage. */
export function stageLabel(stage: IdeaStage): string {
  return IDEA_STAGES.find((entry) => entry.value === stage)?.label ?? stage
}

/**
 * One thing a stage change asks the owner before it happens, by its `id` in
 * the answers `POST /api/ideas/stage` takes: a line of text, or one of the
 * `options` of a choice, answered by its `value`; or a date, answered as
 * `YYYY-MM-DD`.
 */
export type StageQuestion =
  | { id: string; label: string; kind: 'text' }
  | { id: string; label: string; kind: 'date' }
  | { id: string; label: string; kind: 'choice'; options: readonly StageOption[] }

/** One answer a choice offers: the value the vault writes, the label Studio shows. */
export interface StageOption {
  value: string
  label: string
}

/** The formats of a script, as the vault writes them in `formato`. */
export const SCRIPT_FORMATS = [
  { value: 'Reel', label: 'Reel' },
  { value: 'Carosello', label: 'Carousel' },
] as const

export type ScriptFormat = (typeof SCRIPT_FORMATS)[number]['value']

/** Script: the format, written in `formato`; it decides the script note's template and folder. */
const FORMAT: StageQuestion = { id: 'format', label: 'Format', kind: 'choice', options: SCRIPT_FORMATS }

/** To shoot: the day the script is recorded, written in `registrazione`; it names the script note. */
const RECORDING: StageQuestion = { id: 'recording', label: 'Recording date', kind: 'date' }

/** On hold: when to pick the idea up again, written in `riprendere_se`. */
const RESUME_IF: StageQuestion = { id: 'resumeIf', label: 'Pick it up again if', kind: 'text' }
/** Discarded: why, written in `motivo`. */
const REASON: StageQuestion = { id: 'reason', label: 'Why discard it', kind: 'text' }

/**
 * What moving an idea from `from` to `to` asks, in order; nothing for most
 * changes, nor for going back to Script from a later stage. The web app asks these before sending the change, the server
 * refuses a change without them (`server/ideas/stageChange.ts`).
 */
export function stageQuestions(to: IdeaStage, from?: IdeaStage): StageQuestion[] {
  if (to === 'In attesa di novità') return [RESUME_IF]
  if (to === 'Scartata') return [REASON]
  // Back to Script from a later stage: the format was chosen already, the script note goes back.
  if (to === 'Copione') return from === 'Da girare' || from === 'Programmato' || from === 'Pubblicato' ? [] : [FORMAT]
  if (to === 'Da girare') return [RECORDING]
  return []
}
