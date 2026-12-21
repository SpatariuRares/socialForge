/**
 * Applies a stage change to an idea note: the one path from the plan
 * (`planStageChange`) to the vault, used by a change by hand
 * (`POST /api/ideas/stage`) and by the ideas that follow Publishing
 * (`followPublishing.ts`). The script note it creates or moves, the idea's
 * own fields and its rename go through one planned change of the vault
 * writer, all or nothing.
 */
import type { Idea } from '../publishing/ideaNotes'
import { editNote } from './noteEdit'
import { refused, saveNote, vaultRefusal, type NoteContext, type Saved } from './noteSave'
import { scriptCreateOperation } from './scriptCreate'
import { scriptLink, scriptMoveOperation } from './scriptMove'
import { planStageChange, type StageAnswers } from './stageChange'
import type { VaultNote } from './vaultWriter'

/** Moves `idea`, read as `note`, to the stage `to` with `answers`; written only if the note is still as read. */
export async function applyStageChange(context: NoteContext, note: VaultNote, idea: Idea, to: string, answers: StageAnswers = {}): Promise<Saved> {
  const { paths, today } = context
  const plan = planStageChange(idea.stage, to, answers, note.path, { scripted: scriptLink(idea.fields.copione) !== undefined })
  if (!plan.ok) return { ok: false, status: 400, refusal: { code: 'invalid', error: plan.error } }
  const noVault = (plan.move !== undefined || plan.script !== undefined) && (await vaultRefusal(paths))
  if (noVault) return noVault
  const script = plan.create && (await scriptCreateOperation(plan.create, idea, note.path, paths, today()))
  if (script && !script.ok) return script
  // The script note the idea already links follows it; its links, the idea's `copione` included, are rewritten by the planned change.
  const moved = plan.script && (await scriptMoveOperation(plan.script, idea, paths, today()))
  if (moved && !moved.ok) return moved
  const fields: [string, string][] = [...plan.fields, ...(script ? [[plan.create!.link, `[[${script.link}]]`] as [string, string]] : []), ['updated', today()]]
  const markdown = editNote(note.markdown, { fields })
  if (markdown === undefined) return refused('not-found', `No idea note at ${note.path}`)
  const also = [...(script ? [script.operation] : []), ...(moved && moved.operation ? [moved.operation] : [])]
  return saveNote(context, note.path, markdown, note.version, plan.move, also)
}
