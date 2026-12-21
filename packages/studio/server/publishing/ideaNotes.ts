import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isIdeaStage, type IdeaStage } from '../../shared/ideaStages'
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
 * note carries its Markdown below the frontmatter too. Throws when the folder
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
    if (hasUnclosedFrontmatter(markdown)) {
      source.problems.push({ path, reason: 'the frontmatter is not closed by a "---" line' })
      continue
    }
    const fields = withPriority(parseFrontmatter(markdown))
    const segments = path.split('/')
    const name = segments[segments.length - 1].replace(/\.md$/, '')
    const section = segments.length > 1 ? segments[0] : undefined
    const type = typeof fields.tipo === 'string' ? fields.tipo.trim().toLowerCase() : undefined
    const note: IdeasSourceNote = { path, section, title: type === 'idea' ? name.replace(IDEA_PREFIXES, '') : name, fields }
    if (options.bodies) note.body = bodyOf(markdown)
    source.notes.push(note)

    if (type === 'copione') source.scripts.push(note)
    if (type !== 'idea') continue
    const stage = typeof fields.stato === 'string' ? fields.stato.trim() : undefined
    if (stage === undefined) source.problems.push({ path, reason: 'no stage: the frontmatter has no "stato"' })
    else if (!isIdeaStage(stage)) source.problems.push({ path, reason: `unknown stage "${stage}"` })
    else source.ideas.push({ ...note, stage })
  }
  return source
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
