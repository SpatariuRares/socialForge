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
