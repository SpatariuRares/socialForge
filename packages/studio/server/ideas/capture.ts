/**
 * A new idea as the vault writes it by hand (ADR 0001): `Idea - <title>.md`
 * in its section's folder, with `tipo: idea`, `stato: Idea`, `formato: Da
 * decidere`, the fields given and today's `created` and `updated`, and the
 * title as its heading. The frontmatter is written by `editNote`, so values
 * are quoted as a save quotes them.
 */
import type { IdeaCapture } from '../../shared/ideaLake'
import { editNote } from './noteEdit'

/** The longest title Studio takes, so the note's name stays a file name. */
const MAX_TITLE = 200

/** Characters a note name cannot hold, in a file name or in an Obsidian link. */
const NOT_IN_A_NAME = /[\\/:*?"<>|#^[\]\0]/

/** The capture a request sends, trimmed, or why it cannot be taken. */
export function captureRequest(body: Record<string, unknown> | undefined): IdeaCapture | string {
  if (!body) return 'The body is not a JSON object'
  const { title, section, format, source, hook } = body
  if (typeof title !== 'string' || typeof section !== 'string') return 'Send the title and the section of the idea'
  for (const [key, value] of Object.entries({ format, source, hook })) {
    if (value !== undefined && typeof value !== 'string') return `The field "${key}" must be text`
  }
  const name = title.trim()
  if (name === '') return 'Give the idea a title'
  if (name.length > MAX_TITLE) return `The title is longer than ${MAX_TITLE} characters`
  if (name.startsWith('.') || NOT_IN_A_NAME.test(name)) return 'The title cannot start with "." nor hold any of \\ / : * ? " < > | # ^ [ ]'
  const optional = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined)
  return {
    title: name,
    section,
    ...(optional(format) && { format: optional(format) }),
    ...(optional(source) && { source: optional(source) }),
    ...(optional(hook) && { hook: optional(hook) }),
  }
}

/** The new note's path below the ideas folder and its Markdown, created on `today`. */
export function captureNote(capture: IdeaCapture, today: string): { path: string; markdown: string } {
  const fields: [string, string][] = [
    ['tipo', 'idea'],
    ['stato', 'Idea'],
    ['formato', 'Da decidere'],
    ['formato_proposto', capture.format ?? ''],
    ['fonte', capture.source ?? ''],
    ['gancio', capture.hook ?? ''],
    ['created', today],
    ['updated', today],
  ]
  const markdown = editNote('---\n---\n', { fields, body: `# ${capture.title}\n` })!
  return { path: `${capture.section}/Idea - ${capture.title}.md`, markdown }
}
