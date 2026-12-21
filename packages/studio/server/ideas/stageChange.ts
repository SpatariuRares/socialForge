/**
 * The stage transitions of an idea (ADR 0001): for a change from one stage to
 * another, what it asks (`stageQuestions`, shared with the web app) and what it
 * does to the vault. The one place that knows it, behind `planStageChange`.
 *
 * Today every change only edits the idea note's frontmatter: `stato`, the
 * field its answer fills (`riprendere_se` for On hold, `motivo` for
 * Discarded), and leaving On hold or Discarded removes the field that stage
 * had written, so bringing an idea back undoes it. Later transitions add file
 * operations to the plan (renaming `Idea - X` to `Bozza - X`, creating the
 * script note), applied by the route through the vault writer.
 */
import { isIdeaStage, stageLabel, stageQuestions, type IdeaStage } from '../../shared/ideaStages'

/** The answers a change sends, by question id. */
export type StageAnswers = Record<string, string>

/** What a stage change writes. */
export interface StagePlan {
  ok: true
  /** The frontmatter fields of the idea note to write, in order; an empty value removes the field. */
  fields: [key: string, value: string][]
}

export type StagePlanning = StagePlan | { ok: false; error: string }

/** The frontmatter field each question's answer is written in. */
const ANSWER_FIELDS: Record<string, string> = { resumeIf: 'riprendere_se', reason: 'motivo' }

/** The fields a stage writes from its answers, removed when the idea leaves it. */
const STAGE_FIELDS: Partial<Record<IdeaStage, string[]>> = { 'In attesa di novità': ['riprendere_se'], Scartata: ['motivo'] }

/** The plan to move an idea at stage `from` to `to` with `answers`, or why it cannot happen. */
export function planStageChange(from: IdeaStage, to: string, answers: StageAnswers = {}): StagePlanning {
  if (!isIdeaStage(to)) return { ok: false, error: `Unknown stage "${to}"` }
  if (to === from) return { ok: false, error: `The idea is already at ${from}` }
  const questions = stageQuestions(to, from)
  const missing = questions.filter((question) => (answers[question.id] ?? '').trim() === '')
  if (missing.length) return { ok: false, error: `Moving to ${stageLabel(to)} asks: ${missing.map((question) => question.label).join(', ')}` }

  const fields: [string, string][] = [['stato', to]]
  for (const key of STAGE_FIELDS[from] ?? []) fields.push([key, ''])
  for (const question of questions) fields.push([ANSWER_FIELDS[question.id], answers[question.id].trim()])
  return { ok: true, fields }
}
