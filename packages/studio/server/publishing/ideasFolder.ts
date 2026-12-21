import { readFile, stat } from 'node:fs/promises'
import { parseIdeas } from './ideas'
import { readIdeasSource, type IdeasSourceNote } from './ideaNotes'
import type { FrontmatterValue } from './ideasFrontmatter'

/**
 * Frontmatter fields that name a note's themes: dedicated topic fields only.
 * `tags` describe the note (its type, its format), not its subject.
 */
const THEME_FIELDS = ['themes', 'temi']
/** Frontmatter fields that link a note to its post folder. */
const POST_FIELDS = ['post', 'posts', 'reelforge']

export interface IdeasOptions {
  /** Themes to leave out, compared without case (e.g. the page, which every note names). */
  ignore?: string[]
}

/**
 * The themes of each post, keyed by the linked post name, from the ideas
 * source `path`:
 *
 * - a Markdown file: the heading format of `parseIdeas`;
 * - a folder: every `.md` note below it (hidden folders left out) whose
 *   frontmatter links a post, with the themes of its frontmatter, read
 *   through the shared reader of the ideas source (`readIdeasSource`).
 *   Several notes linking one post add up their themes.
 *
 * Ignored themes are left out of both. Throws when `path` cannot be read.
 */
export async function readIdeas(path: string, options: IdeasOptions = {}): Promise<Map<string, string[]>> {
  const ideas = (await stat(path)).isDirectory() ? await readFolder(path) : parseIdeas(await readFile(path, 'utf8'))
  const ignored = new Set((options.ignore ?? []).map((theme) => theme.toLowerCase()))
  const kept = new Map<string, string[]>()
  for (const [post, themes] of ideas) {
    const left = themes.filter((theme) => !ignored.has(theme.toLowerCase()))
    if (left.length > 0) kept.set(post, left)
  }
  return kept
}

/**
 * The posts one note links and the themes it gives them, from its
 * frontmatter `fields`:
 *
 * - themes: `themes` and `temi`, a list or one value; a leading `#` is
 *   dropped (`tags` are not read);
 * - posts: `post`, `posts` and `reelforge`, a list or one value, each a post
 *   folder (`seed-round`) or a wikilink to it (`[[seed-round|label]]`, whose
 *   last path segment is the folder).
 */
function noteIdeas(fields: Record<string, FrontmatterValue>): { posts: string[]; themes: string[] } {
  const themes = THEME_FIELDS.flatMap((field) => list(fields[field]))
    .map((theme) => theme.replace(/^#/, '').trim())
    .filter((theme) => theme !== '')
  const posts = POST_FIELDS.flatMap((field) => list(fields[field])).map(postName).filter((post) => post !== '')
  return { posts: [...new Set(posts)], themes: [...new Set(themes)] }
}

function list(value: FrontmatterValue | undefined): string[] {
  if (value === undefined) return []
  return typeof value === 'string' ? [value] : value
}

/** The post folder a link names: `[[path/folder#heading|label]]` gives `folder`. */
function postName(link: string): string {
  const wikilink = /^\[\[([^\]|#]+)(?:[#|][^\]]*)?\]\]$/.exec(link.trim())
  const target = wikilink ? wikilink[1] : link
  return target.trim().split('/').pop()!.replace(/\.md$/, '').trim()
}

/**
 * The posts each note of an ideas folder links, for the notes that link
 * more than one: those posts are versions of one idea. An ideas file (the
 * heading format) gives none, since a heading is a theme, not one idea.
 * Throws when `path` cannot be read.
 */
export async function readIdeaNoteLinks(path: string): Promise<string[][]> {
  if (!(await stat(path)).isDirectory()) return []
  return (await readNotes(path)).map((note) => noteIdeas(note.fields).posts).filter((posts) => posts.length > 1)
}

async function readFolder(dir: string): Promise<Map<string, string[]>> {
  const ideas = new Map<string, string[]>()
  for (const note of await readNotes(dir)) {
    const { posts, themes } = noteIdeas(note.fields)
    for (const post of posts) {
      const postThemes = ideas.get(post) ?? []
      for (const theme of themes) if (!postThemes.includes(theme)) postThemes.push(theme)
      ideas.set(post, postThemes)
    }
  }
  return ideas
}

/**
 * Every readable note of the ideas folder, from the shared reader. A note
 * that cannot be opened fails the whole read, as the themes of a partly read
 * source would be wrong without a word.
 */
async function readNotes(dir: string): Promise<IdeasSourceNote[]> {
  const source = await readIdeasSource(dir)
  const unreadable = source.problems.find((problem) => problem.reason.startsWith('cannot be read'))
  if (unreadable) throw new Error(`${unreadable.path} ${unreadable.reason}`)
  return source.notes
}
