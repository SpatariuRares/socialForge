/**
 * Edits a note's Markdown the way a person would in Obsidian: only the
 * frontmatter lines of the fields set change, in place; a field the note does
 * not have yet is added at the end of the frontmatter; every other line, the
 * fields Studio does not know, their order and comments, and the body, stays
 * byte for byte. `priorita` (no accent) is always written as `priorità`.
 */

/**
 * A field's value: text, written plain when YAML reads it back as the same
 * text, else double quoted; or a list of ids, written double quoted, one
 * item as a single value (`key: "a"`) and several as a block list
 * (`key:` then `  - "a"` lines). Empty text or an empty list removes the field.
 */
export type FieldValue = string | string[]

export interface NoteEdit {
  /** Fields to write, in order. */
  fields: [key: string, value: FieldValue][]
  /** The new Markdown below the frontmatter; the note's own when absent. */
  body?: string
}

/** The note with the edit applied; undefined for a note without a closed frontmatter block. */
export function editNote(markdown: string, edit: NoteEdit): string | undefined {
  // Each line with its own line ending, so what is not edited is kept as written.
  const lines = markdown.split(/(?<=\n)/)
  const content = (line: string) => line.replace(/\r?\n$/, '')
  if (content(lines[0] ?? '').trim() !== '---') return undefined
  const end = lines.findIndex((line, index) => index > 0 && content(line).trim() === '---')
  if (end < 0) return undefined
  const eol = /\r\n$/.test(lines[0]) ? '\r\n' : '\n'

  const block = lines.slice(1, end).map(content)
  accentPriority(block)
  for (const [key, value] of edit.fields) setField(block, key, value)

  const closing = lines[end]
  // A new body takes the note's line ending, so a CRLF note stays CRLF throughout.
  const tail = edit.body?.replace(/\r?\n/g, eol) ?? lines.slice(end + 1).join('')
  const head = ['---', ...block].map((line) => line + eol).join('') + content(closing)
  return head + (/\n$/.test(closing) ? closing.slice(content(closing).length) : tail === '' ? '' : eol) + tail
}

/** The lines of a top-level field: its `key:` line and the indented lines below it (a block list). */
function fieldLines(block: string[], key: string): [start: number, count: number] | undefined {
  const start = block.findIndex((line) => keyOf(line) === key)
  if (start < 0) return undefined
  let count = 1
  while (start + count < block.length && /^\s+\S/.test(block[start + count])) count += 1
  return [start, count]
}

function keyOf(line: string): string | undefined {
  return /^([^\s#:][^:]*):(?:\s|$)/.exec(line)?.[1].trim()
}

function setField(block: string[], key: string, value: FieldValue): void {
  const lines = fieldLines(block, key)
  const written = Array.isArray(value) ? listLines(key, value) : scalarLines(key, value)
  if (lines) block.splice(lines[0], lines[1], ...written)
  else block.push(...written)
}

function scalarLines(key: string, value: string): string[] {
  const text = oneLine(value)
  return text === '' ? [] : [`${key}: ${scalar(text)}`]
}

function listLines(key: string, values: string[]): string[] {
  const items = values.map(oneLine).filter((item) => item !== '')
  if (items.length === 1) return [`${key}: ${quoted(items[0])}`]
  return items.length === 0 ? [] : [`${key}:`, ...items.map((item) => `  - ${quoted(item)}`)]
}

const oneLine = (value: string) => value.replace(/\s*\r?\n\s*/g, ' ').trim()

/** `priorita` renamed `priorità` in place; dropped when the note has both (`priorità` wins, as the reader does). */
function accentPriority(block: string[]): void {
  const plain = fieldLines(block, 'priorita')
  if (!plain) return
  if (fieldLines(block, 'priorità')) block.splice(plain[0], plain[1])
  else block[plain[0]] = block[plain[0]].replace(/^priorita/, 'priorità')
}

/** A scalar as YAML reads it back as the same text: plain when it can be, else double quoted. */
function scalar(text: string): string {
  const plain = !/^[-?:,[\]{}#&*!|>'"%@`]/.test(text) && !/:(\s|$)/.test(text) && !/\s#/.test(text)
  return plain ? text : quoted(text)
}

const quoted = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
