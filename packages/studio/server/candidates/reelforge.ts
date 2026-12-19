/**
 * Reads the ReelForge planning files, as files only (ReelForge is never
 * imported): the Post briefs `<renders>/<id>/brief.md` written by its
 * `to-briefs` skill and the Batch plans `<renders>/plans/*.md` written by its
 * `plan-posts` skill. Nothing is ever written.
 */
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Format } from '../../shared/calendar'
import { validFormats } from './folders'

export interface PostBrief {
  id: string
  kind: 'post' | 'resource'
  status: 'ready' | 'in-progress' | 'done'
  formats?: Format[]
  blockedBy: string[]
  plan?: string
  angle?: string
  hook?: string
}

export interface PlannedPost {
  id: string
  /** The plan, relative to the renders folder: `plans/<file>`. */
  plan: string
  formats?: Format[]
  angle?: string
  hook?: string
}

/** Every readable Post brief of the renders folder. A brief that cannot be read is skipped with a warning. */
export async function readBriefs(rendersDir: string): Promise<PostBrief[]> {
  const briefs: PostBrief[] = []
  for (const name of await listEntries(rendersDir, true)) {
    const text = await readText(join(rendersDir, name, 'brief.md'))
    if (text === undefined) continue
    const brief = parseBrief(text)
    if (brief) briefs.push(brief)
    else console.warn(`Skipping ${name}/brief.md: its +++ header cannot be read`)
  }
  return briefs
}

export function parseBrief(text: string): PostBrief | undefined {
  const match = /^\uFEFF?\+\+\+\r?\n([\s\S]*?)\r?\n\+\+\+\s*(?:\r?\n|$)([\s\S]*)$/.exec(text)
  if (!match) return undefined
  const header = parseTomlHeader(match[1])
  const { id, kind, status } = header
  if (typeof id !== 'string' || id === '') return undefined
  if (kind !== 'post' && kind !== 'resource') return undefined
  if (status !== 'ready' && status !== 'in-progress' && status !== 'done') return undefined
  const sections = markdownSections(match[2], '## ')
  const brief: PostBrief = {
    id,
    kind,
    status,
    blockedBy: Array.isArray(header.blocked_by) ? header.blocked_by : [],
  }
  const formats = validFormats(header.formats)
  if (formats) brief.formats = formats
  if (typeof header.plan === 'string' && header.plan !== '') brief.plan = header.plan
  const angle = firstLine(sections.get('Angle'))
  if (angle) brief.angle = angle
  const hook = firstLine(sections.get('Hook'))
  if (hook) brief.hook = hook
  return brief
}

/** The posts under `## Chosen` of every Batch plan in `<renders>/plans/`. */
export async function readPlans(rendersDir: string): Promise<PlannedPost[]> {
  const posts: PlannedPost[] = []
  const plansDir = join(rendersDir, 'plans')
  for (const file of await listEntries(plansDir, false)) {
    if (!file.endsWith('.md')) continue
    const text = await readText(join(plansDir, file))
    if (text !== undefined) posts.push(...parsePlan(text, `plans/${file}`))
  }
  return posts
}

export function parsePlan(text: string, plan: string): PlannedPost[] {
  const chosen = markdownSections(text, '## ').get('Chosen')
  if (chosen === undefined) return []
  const posts: PlannedPost[] = []
  for (const [id, body] of markdownSections(chosen, '### ')) {
    const fields = new Map<string, string>()
    for (const line of body.split(/\r?\n/)) {
      const field = /^- ([A-Za-z]+): *(.*)$/.exec(line.trim())
      if (field) fields.set(field[1].toLowerCase(), field[2].trim())
    }
    const post: PlannedPost = { id, plan }
    const formats = validFormats(
      fields
        .get('formats')
        ?.split(',')
        .map((format) => format.trim()),
    )
    if (formats) post.formats = formats
    if (fields.get('angle')) post.angle = fields.get('angle')
    if (fields.get('hook')) post.hook = fields.get('hook')
    posts.push(post)
  }
  return posts
}

/**
 * The flat `key = value` lines of a TOML header, for the values a brief
 * uses: strings and arrays of strings. Tables (`[reader_test]`) and the lines
 * after them are ignored.
 */
function parseTomlHeader(header: string): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {}
  for (const raw of header.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('[')) break
    const pair = /^([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*(.+)$/.exec(line)
    if (!pair) continue
    const value = pair[2].trim()
    if (value.startsWith('[')) {
      values[pair[1]] = [...value.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((item) => unescape(item[1]))
    } else {
      const string = /^"((?:[^"\\]|\\.)*)"/.exec(value)
      if (string) values[pair[1]] = unescape(string[1])
    }
  }
  return values
}

function unescape(value: string): string {
  return value.replace(/\\(["\\])/g, '$1')
}

/** The sections of a Markdown text under headings with this prefix, by heading text. */
function markdownSections(text: string, prefix: '## ' | '### '): Map<string, string> {
  const sections = new Map<string, string>()
  let heading: string | undefined
  let lines: string[] = []
  const close = () => {
    if (heading !== undefined && !sections.has(heading)) sections.set(heading, lines.join('\n'))
  }
  const stop = prefix === '### ' ? /^#{1,2} / : /^# /
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith(prefix)) {
      close()
      heading = line.slice(prefix.length).trim()
      lines = []
    } else if (stop.test(line)) {
      close()
      heading = undefined
    } else if (heading !== undefined) {
      lines.push(line)
    }
  }
  close()
  return sections
}

function firstLine(section: string | undefined): string | undefined {
  return section
    ?.split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line !== '' && !line.startsWith('<'))
}

async function listEntries(dir: string, directories: boolean): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries
      .filter((entry) => !entry.name.startsWith('.') && (directories ? entry.isDirectory() : entry.isFile()))
      .map((entry) => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

async function readText(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT' || (error as NodeJS.ErrnoException).code === 'EISDIR')
      return undefined
    throw error
  }
}
