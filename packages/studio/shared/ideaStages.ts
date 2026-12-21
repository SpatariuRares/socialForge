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
 * the answers `POST /api/ideas/stage` takes. `text` is a line of text; later
 * transitions add other kinds (a choice of format, a date).
 */
export interface StageQuestion {
  id: string
  label: string
  kind: 'text'
}

/** On hold: when to pick the idea up again, written in `riprendere_se`. */
const RESUME_IF: StageQuestion = { id: 'resumeIf', label: 'Pick it up again if', kind: 'text' }
/** Discarded: why, written in `motivo`. */
const REASON: StageQuestion = { id: 'reason', label: 'Why discard it', kind: 'text' }

/**
 * What moving an idea from `from` to `to` asks, in order; nothing for most
 * changes. The web app asks these before sending the change, the server
 * refuses a change without them (`server/ideas/stageChange.ts`).
 */
export function stageQuestions(to: IdeaStage, _from?: IdeaStage): StageQuestion[] {
  if (to === 'In attesa di novità') return [RESUME_IF]
  if (to === 'Scartata') return [REASON]
  return []
}
