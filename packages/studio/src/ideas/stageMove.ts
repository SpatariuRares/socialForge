import type { IdeaDetails, IdeaRefusal, IdeaStageChange } from '../../shared/ideaLake'
import { api } from '../shell/profile'

/** How a stage change ended: moved, refused because the note changed outside Studio, or failed with a reason. */
export type StageMove = { ok: true; details: IdeaDetails } | { ok: false; conflict: true } | { ok: false; conflict: false; error: string }

/** Sends a stage change (`POST /api/ideas/stage`): the board's drops and the details panel both move ideas this way. */
export async function moveIdea(change: IdeaStageChange): Promise<StageMove> {
  try {
    const response = await fetch(api('/api/ideas/stage'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(change) })
    const body = await response.json().catch(() => ({}))
    if ((body as IdeaRefusal).code === 'changed-outside-studio') return { ok: false, conflict: true }
    if (!response.ok) return { ok: false, conflict: false, error: (body as IdeaRefusal).error ?? `status ${response.status}` }
    return { ok: true, details: body as IdeaDetails }
  } catch (error) {
    return { ok: false, conflict: false, error: (error as Error).message }
  }
}

/** The drag data of an idea card: its path. */
export const IDEA_DRAG_TYPE = 'application/x-studio-idea'
