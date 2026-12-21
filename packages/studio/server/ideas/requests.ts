/**
 * The bodies the Idea Lake's writing routes take (`routes.ts`), read from
 * the JSON a request sends: each parser gives the request, or why it cannot
 * be read (a 400 `invalid` refusal). A capture is read by `capture.ts`.
 */
import type { IdeaFields, IdeaLinksUpdate, IdeaStageChange, IdeaUpdate } from '../../shared/ideaLake'
import type { StageAnswers } from './stageChange'

/** The idea fields Studio edits, and the frontmatter key each one writes. */
export const FIELD_KEYS: Record<Exclude<keyof IdeaFields, 'section'>, string> = { format: 'formato_proposto', source: 'fonte', priority: 'priorità', hook: 'gancio' }

/** The update a save sends, or why it cannot be read. */
export function ideaUpdate(body: Record<string, unknown> | undefined): IdeaUpdate | string {
  if (!body) return 'The body is not a JSON object'
  const { path, version, fields, body: markdown } = body
  if (typeof path !== 'string' || typeof version !== 'string') return 'Send the path and the version of the note'
  if (markdown !== undefined && typeof markdown !== 'string') return 'The body must be text'
  if (fields !== undefined && (typeof fields !== 'object' || fields === null || Array.isArray(fields))) return 'The fields must be an object'
  const given = (fields ?? {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(given)) {
    if (!(key in FIELD_KEYS) && key !== 'section') return `Unknown field "${key}"`
    if (typeof value !== 'string') return `The field "${key}" must be text`
  }
  if (given.priority !== undefined && given.priority !== 'subito' && given.priority !== '') return 'The priority is "subito" or empty'
  return { path, version, fields: given as IdeaFields, ...(markdown !== undefined && { body: markdown }) }
}

/** The stage change a request sends, or why it cannot be read. */
export function stageChange(body: Record<string, unknown> | undefined): IdeaStageChange | string {
  if (!body) return 'The body is not a JSON object'
  const { path, version, stage, answers } = body
  if (typeof path !== 'string' || typeof version !== 'string') return 'Send the path and the version of the note'
  if (typeof stage !== 'string') return 'Send the stage to move the idea to'
  if (answers !== undefined && (typeof answers !== 'object' || answers === null || Array.isArray(answers))) return 'The answers must be an object'
  const given = (answers ?? {}) as Record<string, unknown>
  for (const [key, value] of Object.entries(given)) if (typeof value !== 'string') return `The answer "${key}" must be text`
  return { path, version, stage, answers: given as StageAnswers }
}

/** The links a save sends, or why they cannot be read. */
export function linksUpdate(body: Record<string, unknown> | undefined): IdeaLinksUpdate | string {
  if (!body) return 'The body is not a JSON object'
  const { path, version, posts } = body
  if (typeof path !== 'string' || typeof version !== 'string') return 'Send the path and the version of the note'
  if (!Array.isArray(posts) || posts.some((id) => typeof id !== 'string' || id.trim() === '')) return 'The posts must be a list of post ids'
  return { path, version, posts: [...new Set(posts.map((id: string) => id.trim()))] }
}
