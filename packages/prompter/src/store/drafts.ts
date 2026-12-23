/** The drafts of a content folder, for the author to choose what is being recorded. */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loads } from '../../../forge/src/project/toml.ts'
import { Problem, reason } from '../problem.ts'
import type { Drafts } from '../types.ts'

const PROJECT_FILE = 'reelforge.toml'
const STATES = ['drafts', 'approved', 'published']

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** `title` or `name` of the copy.json; undefined when it has neither or cannot be read. */
function titleOf(copy: string): string | undefined {
  try {
    const read = JSON.parse(readFileSync(copy, 'utf8'))
    return text(read?.title) ?? text(read?.name)
  } catch {
    return undefined
  }
}

/** The drafts folder as the project calls it, in the `[states]` of its reelforge.toml; undefined when it does not say. */
function draftsOf(project: string | null): string | undefined {
  const file = project && join(project, PROJECT_FILE)
  if (!file || !existsSync(file)) return undefined
  try {
    const states = loads(readFileSync(file, 'utf8')).get('states')
    return states instanceof Map ? text(states.get('drafts')) : undefined
  } catch (error) {
    throw new Problem(
      `${file} cannot be read (${reason(error)})`,
      `Il file ${PROJECT_FILE} del progetto ha un errore: correggilo e ricarica la pagina.`,
    )
  }
}

/** The posts in the drafts folder of `content`, or in `content` when it has no state folders; the last one worked on first. */
export function listDrafts(content: string, project: string | null): Drafts {
  const root = resolve(content)
  if (!existsSync(root)) {
    throw new Problem(`no content folder at ${root}`, `La cartella dei contenuti non c’è più: ${root}. Riavvia il prompter con --content=<cartella>.`)
  }
  const hasStates = STATES.some((state) => existsSync(join(root, state)))
  const folder = join(root, draftsOf(project) ?? (hasStates ? 'drafts' : ''))
  const drafts = (existsSync(folder) ? readdirSync(folder) : [])
    .map((id) => ({ id, folder: join(folder, id), written: statSync(join(folder, id, 'copy.json'), { throwIfNoEntry: false })?.mtimeMs }))
    .filter((post) => post.written !== undefined)
    .sort((a, b) => b.written! - a.written! || b.id.localeCompare(a.id))
    .map(({ id, folder }) => ({ id, title: titleOf(join(folder, 'copy.json')) ?? id, folder }))
  return { folder, drafts }
}
