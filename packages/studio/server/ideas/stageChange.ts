/**
 * The stage transitions of an idea (ADR 0001): for a change from one stage to
 * another, what it asks (`stageQuestions`, shared with the web app) and what it
 * does to the vault. The one place that knows it, behind `planStageChange`.
 *
 * Today every change only edits the idea note's frontmatter: `stato`, the
 * field its answer fills (`riprendere_se` for On hold, `motivo` for
 * Discarded), and leaving On hold or Discarded removes the field that stage
 * had written, so bringing an idea back undoes it. Idea → Bozza also renames
 * the note from `Idea - X` to `Bozza - X` in the same section (`move`); a
 * section change moves it to that section's folder (`sectionMove`). → Copione
 * writes the format asked in `formato` and creates the idea's script note
 * (`create`): `Reel - Copione - X` or `Carosello - Copione - X`, from that
 * format's template in that format's scripts folder, linked from the idea's
 * `copione`; the idea note does not move. The route applies the plan through
 * the vault writer's planned change, which creates, writes and moves the notes
 * all or nothing and rewrites every wikilink to a moved note.
 */
import { isIdeaStage, stageLabel, stageQuestions, type IdeaStage, type ScriptFormat } from '../../shared/ideaStages'
import type { IdeaLakePath } from '../../shared/setup'

/** The answers a change sends, by question id. */
export type StageAnswers = Record<string, string>

/** What a stage change writes. */
export interface StagePlan {
  ok: true
  /** The frontmatter fields of the idea note to write, in order; an empty value removes the field. */
  fields: [key: string, value: string][]
  /** The idea note's new path below the ideas folder, when the change renames or moves it. */
  move?: string
  /** The script note the change creates, linked from the idea's `link` field. */
  create?: ScriptCreate
}

/** A script note to create from a template (→ Copione); later stages move it (#63). */
export interface ScriptCreate {
  /** Its format, as `formato` writes it. */
  format: ScriptFormat
  /** The Idea Lake path of the folder it is created in. */
  folder: Extract<IdeaLakePath, 'reelScripts' | 'carouselScripts'>
  /** The Idea Lake path of the template it is made from. */
  template: Extract<IdeaLakePath, 'reelTemplate' | 'carouselTemplate'>
  /** Its note name, with `.md`: `<format> - Copione - <title>.md`. */
  name: string
  /** The idea's title, the template's `{{title}}`. */
  title: string
  /** The idea field that links it. */
  link: 'copione'
}

/** What the planner knows of the idea besides its stage. */
export interface StagePlanContext {
  /** The idea already links a script note (`copione`): moving to Copione creates no other. */
  scripted?: boolean
}

export type StagePlanning = StagePlan | { ok: false; error: string }

/** The frontmatter field each question's answer is written in. */
const ANSWER_FIELDS: Record<string, string> = { resumeIf: 'riprendere_se', reason: 'motivo', format: 'formato' }

const SCRIPT_PATHS = {
  Reel: { folder: 'reelScripts', template: 'reelTemplate' },
  Carosello: { folder: 'carouselScripts', template: 'carouselTemplate' },
} as const satisfies Record<ScriptFormat, Pick<ScriptCreate, 'folder' | 'template'>>

/** The fields a stage writes from its answers, removed when the idea leaves it. */
const STAGE_FIELDS: Partial<Record<IdeaStage, string[]>> = { 'In attesa di novità': ['riprendere_se'], Scartata: ['motivo'] }

/** The plan to move the idea at `path` (below the ideas folder), at stage `from`, to `to` with `answers`, or why it cannot happen. */
export function planStageChange(from: IdeaStage, to: string, answers: StageAnswers = {}, path?: string, context: StagePlanContext = {}): StagePlanning {
  if (!isIdeaStage(to)) return { ok: false, error: `Unknown stage "${to}"` }
  if (to === from) return { ok: false, error: `The idea is already at ${from}` }
  const questions = stageQuestions(to, from)
  const missing = questions.filter((question) => (answers[question.id] ?? '').trim() === '')
  if (missing.length) return { ok: false, error: `Moving to ${stageLabel(to)} asks: ${missing.map((question) => question.label).join(', ')}` }
  for (const question of questions) {
    const answer = answers[question.id].trim()
    if (question.kind === 'choice' && !question.options.some((option) => option.value === answer)) {
      return { ok: false, error: `The ${question.label.toLowerCase()} is ${question.options.map((option) => option.value).join(' or ')}, not "${answer}"` }
    }
  }

  const fields: [string, string][] = [['stato', to]]
  for (const key of STAGE_FIELDS[from] ?? []) fields.push([key, ''])
  for (const question of questions) fields.push([ANSWER_FIELDS[question.id], answers[question.id].trim()])
  const renamed = path !== undefined && from === 'Idea' && to === 'Bozza' ? renamedPath(path, 'Idea - ', 'Bozza - ') : undefined
  const create = to === 'Copione' && path !== undefined && !context.scripted ? scriptCreate(answers.format.trim() as ScriptFormat, path) : undefined
  return { ok: true, fields, ...(renamed && { move: renamed }), ...(create && { create }) }
}

/** The script note of the idea at `path` in `format`: named after the idea's title, the note's name without `Idea - ` or `Bozza - `. */
function scriptCreate(format: ScriptFormat, path: string): ScriptCreate {
  const title = path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '').replace(/^(?:Idea|Bozza) - /, '')
  return { format, ...SCRIPT_PATHS[format], name: `${format} - Copione - ${title}.md`, title, link: 'copione' }
}

/** `path` with its note name's `prefix` turned into `next`; undefined when the name has no such prefix. */
function renamedPath(path: string, prefix: string, next: string): string | undefined {
  const slash = path.lastIndexOf('/') + 1
  const name = path.slice(slash)
  return name.startsWith(prefix) ? path.slice(0, slash) + next + name.slice(prefix.length) : undefined
}

/** The path of the idea at `path` once moved to `section`'s folder, its name kept; undefined when it is already there. */
export function sectionMove(path: string, section: string): string | undefined {
  const segments = path.split('/')
  if (segments.length > 1 && segments[0] === section) return undefined
  return `${section}/${segments[segments.length - 1]}`
}
