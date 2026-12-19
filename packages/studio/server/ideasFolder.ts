import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseIdeas } from './ideas'
import { parseFrontmatter, type FrontmatterValue } from './ideasFrontmatter'

/** Frontmatter fields that name a note's themes. */
const THEME_FIELDS = ['themes', 'temi', 'tags']
/** Frontmatter fields that link a note to its post folder. */
const POST_FIELDS = ['post', 'posts', 'reelforge']

export interface IdeasOptions {
  /** Themes to leave out, compared without case (e.g. tags every note has). */
  ignore?: string[]
}

/**
 * The themes of each post, keyed by the linked post name, from the ideas
 * source `path`:
 *
 * - a Markdown file: the heading format of `parseIdeas`;
 * - a folder: every `.md` note below it (hidden folders left out) whose
 *   frontmatter links a post, with the themes of its frontmatter (see
 *   `noteIdeas`). Several notes linking one post add up their themes.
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
 * frontmatter:
 *
 * - themes: `themes`, `temi` and `tags`, a list or one value (a `tags` value
 *   may hold several, split on commas or spaces); a leading `#` is dropped;
 * - posts: `post`, `posts` and `reelforge`, a list or one value, each a post
 *   folder (`seed-round`) or a wikilink to it (`[[seed-round|label]]`, whose
 *   last path segment is the folder).
 */
export function noteIdeas(markdown: string): { posts: string[]; themes: string[] } {
  const fields = parseFrontmatter(markdown)
  const themes = THEME_FIELDS.flatMap((field) => {
    const values = list(fields[field])
    return field === 'tags' && typeof fields[field] === 'string' ? values.flatMap((value) => value.split(/[,\s]+/)) : values
  })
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
  const notes: string[][] = []
  for (const file of await markdownFiles(path)) {
    const { posts } = noteIdeas(await readFile(file, 'utf8'))
    if (posts.length > 1) notes.push(posts)
  }
  return notes
}

async function readFolder(dir: string): Promise<Map<string, string[]>> {
  const ideas = new Map<string, string[]>()
  for (const file of await markdownFiles(dir)) {
    const { posts, themes } = noteIdeas(await readFile(file, 'utf8'))
    for (const post of posts) {
      const postThemes = ideas.get(post) ?? []
      for (const theme of themes) if (!postThemes.includes(theme)) postThemes.push(theme)
      ideas.set(post, postThemes)
    }
  }
  return ideas
}

/** The `.md` files below `dir`, hidden entries left out, in name order. */
async function markdownFiles(dir: string): Promise<string[]> {
  const entries = (await readdir(dir, { withFileTypes: true }))
    .filter((entry) => !entry.name.startsWith('.'))
    .sort((a, b) => a.name.localeCompare(b.name))
  const files: string[] = []
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...(await markdownFiles(path)))
    else if (entry.isFile() && entry.name.endsWith('.md')) files.push(path)
  }
  return files
}
