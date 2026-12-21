import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isIdeaStage, type IdeaStage } from '../../shared/ideaStages'
import { versionOf } from '../ideas/vaultWriter'
import { hasUnclosedFrontmatter, parseFrontmatter, type FrontmatterValue } from './ideasFrontmatter'

/** One Markdown note of the ideas source, whatever its type. */
export interface IdeasSourceNote {
  /** The note's path below the ideas source, `/`-separated, with `.md`. */
  path: string
  /** The folder directly below the ideas source that holds the note; none for a note at its root. */
  section?: string
  /** The note's name; for an idea, without its stage prefix (`Idea - `, `Bozza - `). */
  title: string
  /** Its frontmatter, with `priorita` read as `priorità`. */
  fields: Record<string, FrontmatterValue>
  /** The Markdown below the frontmatter, only when the read asks for it (`{ bodies: true }`). */
  body?: string
  /** The note's version, the hash of its bytes the vault writer checks, with `{ bodies: true }`. */
  version?: string
}

/** A note with `tipo: idea` and a known stage (`stato`). */
export interface Idea extends IdeasSourceNote {
  stage: IdeaStage
}

/** A note of the ideas source Studio could not read, with the reason. */
export interface IdeasSourceProblem {
  path: string
  reason: string
}

export interface IdeasSource {
  /** Every readable note, ideas and scripts included, in path order. */
  notes: IdeasSourceNote[]
  /** The notes with `tipo: idea` and a known stage. */
  ideas: Idea[]
  /** The script notes, `tipo: copione`. */
  scripts: IdeasSourceNote[]
  /** Notes that could not be read: a file that cannot be opened, an unclosed frontmatter, an idea without a known stage. */
  problems: IdeasSourceProblem[]
}

/** Stage prefixes of an idea note's name, as the vault writes them. */
const IDEA_PREFIXES = /^(?:Idea|Bozza) - /

/**
 * Reads the ideas source, a folder of Markdown notes (hidden entries left
 * out), once: the one parser of the notes that the Idea Lake and Publishing's
 * same-theme signal share. A note is an idea when its frontmatter has
 * `tipo: idea`, a script when it has `tipo: copione`. With `bodies`, each
 * note carries its Markdown below the frontmatter and its version too. Throws when the folder
 * itself cannot be read; a note that cannot be read is listed in `problems`.
 */
export async function readIdeasSource(folder: string, options: { bodies?: boolean } = {}): Promise<IdeasSource> {
  const source: IdeasSource = { notes: [], ideas: [], scripts: [], problems: [] }
  for (const path of await markdownFiles(folder)) {
    let markdown: string
    try {
      markdown = await readFile(join(folder, path), 'utf8')
    } catch (error) {
      source.problems.push({ path, reason: `cannot be read: ${(error as Error).message}` })
      continue
    }
    const read = readNote(path, markdown, options)
    if ('reason' in read) {
      source.problems.push(read)
      continue
    }
    source.notes.push(read.note)
    if (read.type === 'copione') source.scripts.push(read.note)
    if (read.type !== 'idea') continue
    if (read.problem) source.problems.push(read.problem)
    else if (read.idea) source.ideas.push(read.idea)
  }
  return source
}

/**
 * One idea note read on its own, as `readIdeasSource` reads it (with its
 * body): undefined when the note is not an idea or Studio cannot read it.
 */
export function readIdea(path: string, markdown: string): Idea | undefined {
  const read = readNote(path, markdown, { bodies: true })
  return 'note' in read ? read.idea : undefined
}

type NoteRead = { note: IdeasSourceNote; type?: string; idea?: Idea; problem?: IdeasSourceProblem } | IdeasSourceProblem

/** One note of the source: a problem when its frontmatter is not closed; an idea with its stage, or the problem with it. */
function readNote(path: string, markdown: string, options: { bodies?: boolean }): NoteRead {
  if (hasUnclosedFrontmatter(markdown)) return { path, reason: 'the frontmatter is not closed by a "---" line' }
  const fields = withPriority(parseFrontmatter(markdown))
  const segments = path.split('/')
  const name = segments[segments.length - 1].replace(/\.md$/, '')
  const section = segments.length > 1 ? segments[0] : undefined
  const type = typeof fields.tipo === 'string' ? fields.tipo.trim().toLowerCase() : undefined
  const note: IdeasSourceNote = { path, section, title: type === 'idea' ? name.replace(IDEA_PREFIXES, '') : name, fields }
  if (options.bodies) {
    note.body = bodyOf(markdown)
    note.version = versionOf(markdown)
  }
  if (type !== 'idea') return { note, type }
  const stage = typeof fields.stato === 'string' ? fields.stato.trim() : undefined
  if (stage === undefined) return { note, type, problem: { path, reason: 'no stage: the frontmatter has no "stato"' } }
  if (!isIdeaStage(stage)) return { note, type, problem: { path, reason: `unknown stage "${stage}"` } }
  return { note, type, idea: { ...note, stage } }
}

/** The Markdown below the frontmatter block, the whole note when it has none. */
function bodyOf(markdown: string): string {
  const lines = markdown.split(/\r?\n/)
  if (lines[0]?.trim() !== '---') return markdown
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---')
  return lines.slice(end + 1).join('\n')
}

/** The fields with `priorita` (no accent) read as `priorità`; `priorità` wins when both are set. */
function withPriority(fields: Record<string, FrontmatterValue>): Record<string, FrontmatterValue> {
  if (!('priorita' in fields)) return fields
  const { priorita, ...rest } = fields
  return 'priorità' in rest ? rest : { ...rest, 'priorità': priorita }
}

/** The `.md` files below `dir`, relative and `/`-separated, hidden entries left out, in name order. */
async function markdownFiles(dir: string, prefix = ''): Promise<string[]> {
  const entries = (await readdir(join(dir, prefix), { withFileTypes: true }))
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
  const files: string[] = []
  for (const entry of entries) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await markdownFiles(dir, path)))
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(path)
  }
  return files
}
