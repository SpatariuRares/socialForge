/**
 * An idea as the web app shows it: a card of the board (`IdeaCard`) and the
 * details panel (`IdeaDetails`), mapped from the note the reader gives
 * (`readIdeasSource`, `readIdea`). The hook, the priority and the
 * `obsidian://` link are read here once, for both.
 */
import { basename, join, relative, sep } from 'node:path'
import type { IdeaCard, IdeaDetails } from '../../shared/ideaLake'
import type { IdeaLakePaths } from '../../shared/setup'
import type { Idea } from '../publishing/ideaNotes'
import type { FrontmatterValue } from '../publishing/ideasFrontmatter'
import { linkedPosts, POSTS_FIELD } from './postLinks'
import type { VaultNote } from './vaultWriter'

/** One idea, as the details panel edits it. */
export function details(idea: Idea, note: VaultNote, paths: IdeaLakePaths): IdeaDetails {
  const obsidian = obsidianLink(paths, idea.path)
  const posts = linkedPosts(idea.fields[POSTS_FIELD])
  return {
    path: idea.path,
    title: idea.title,
    ...(idea.section && { section: idea.section }),
    stage: idea.stage,
    format: joined(idea.fields.formato_proposto),
    source: joined(idea.fields.fonte),
    priority: isSubito(idea) ? 'subito' : '',
    hook: joined(idea.fields.gancio) || (boldLead(idea.body ?? '') ?? ''),
    body: idea.body ?? '',
    version: note.version,
    ...(obsidian && { obsidian }),
    ...(posts.length > 0 && { posts }),
  }
}

/** One idea, as a card of the board shows it. */
export function card(idea: Idea): IdeaCard {
  const format = text(idea.fields.formato_proposto)
  const hook = text(idea.fields.gancio) ?? boldLead(idea.body ?? '')
  const resumeIf = text(idea.fields.riprendere_se)
  const reason = text(idea.fields.motivo)
  const posts = linkedPosts(idea.fields[POSTS_FIELD])
  return {
    path: idea.path,
    title: idea.title,
    ...(idea.section && { section: idea.section }),
    stage: idea.stage,
    ...(format && { format }),
    ...(isSubito(idea) && { priority: 'subito' as const }),
    ...(hook && { hook }),
    ...(resumeIf && { resumeIf }),
    ...(reason && { reason }),
    ...(posts.length > 0 && { posts }),
    ...(idea.version && { version: idea.version }),
  }
}

/** The sections that hold at least one idea, in name order: the board's sections. */
export function sectionsOf(ideas: Idea[]): string[] {
  return [...new Set(ideas.flatMap((idea) => (idea.section ? [idea.section] : [])))].sort((a, b) => a.localeCompare(b))
}

/** Whether another idea than the one at `except` has `title` in `section`, titles compared without case: two notes would share a name. */
export function hasTitleTwin(ideas: Idea[], section: string, title: string, except?: string): boolean {
  return ideas.some((idea) => idea.section === section && idea.path !== except && idea.title.localeCompare(title, undefined, { sensitivity: 'accent' }) === 0)
}

function isSubito(idea: Idea): boolean {
  return text(idea.fields['priorità'])?.toLowerCase() === 'subito'
}

/** `obsidian://open` on the note, when the vault root holds the ideas folder; the vault is named after its folder. */
function obsidianLink({ vault, ideas }: IdeaLakePaths, path: string): string | undefined {
  if (!vault || !ideas) return undefined
  const file = relative(vault, join(ideas, ...path.split('/')))
  if (file === '' || file.startsWith('..') || file.startsWith(sep)) return undefined
  const name = file.split(sep).join('/').replace(/\.md$/, '')
  return `obsidian://open?vault=${encodeURIComponent(basename(vault))}&file=${encodeURIComponent(name)}`
}

/** A field's text, a list joined by commas; empty when absent. */
function joined(value: FrontmatterValue | undefined): string {
  return Array.isArray(value) ? value.join(', ') : (value?.trim() ?? '')
}

/** A field's text, trimmed; none for a list or an empty value. */
function text(value: FrontmatterValue | undefined): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

/**
 * The body an edit of the hook writes, when the hook is the note's bold lead
 * line (no `gancio`): that line rewritten as `**<hook>**`, or removed with the
 * blank line after it when the hook is emptied, so the note never holds the
 * hook twice. Undefined when the hook lives in `gancio`, or `body` has no bold
 * lead: the hook is written to `gancio`.
 */
export function bodyWithHook(idea: Idea, body: string, hook: string): string | undefined {
  if (joined(idea.fields.gancio) !== '') return undefined
  const lead = boldLeadLine(body)
  if (lead === undefined) return undefined
  const lines = body.split('\n')
  const text = hook.trim()
  const labelled = LABELLED_LEAD.exec(lines[lead].trim())
  if (text === '') lines.splice(lead, lines[lead + 1]?.trim() === '' ? 2 : 1)
  else if (labelled) lines[lead] = `**${labelled[1]}** ${labelled[2]} «${text}»`
  else lines[lead] = lines[lead].replace(/\*\*.+\*\*/, `**${text}**`)
  return lines.join('\n')
}

/** A lead labelled as the vault's ideas write it: `**Gancio** — «the hook»`. */
const LABELLED_LEAD = /^\*\*([^*]+)\*\*\s+([—–-])\s+«(.+)»$/

/**
 * The hook a note writes below its title, as the vault's ideas do: the first
 * paragraph after the `# ` heading, before any other heading, when it is all
 * bold (`**…**`) or a labelled lead (`**Gancio** — «…»`, the text inside «»).
 */
function boldLead(body: string): string | undefined {
  const lead = boldLeadLine(body)
  if (lead === undefined) return undefined
  const line = body.split('\n')[lead].trim()
  return (LABELLED_LEAD.exec(line)?.[3] ?? /\*\*(.+)\*\*/.exec(line)![1]).trim()
}

/** The index of the bold lead line among the lines of `body`; undefined without one. */
function boldLeadLine(body: string): number | undefined {
  const lines = body.split('\n')
  const title = lines.findIndex((line) => /^#\s/.test(line))
  const first = lines.findIndex((line, index) => index > title && line.trim() !== '')
  if (first < 0 || /^#/.test(lines[first])) return undefined
  const line = lines[first].trim()
  return /^\*\*(.+)\*\*$/.test(line) || LABELLED_LEAD.test(line) ? first : undefined
}
