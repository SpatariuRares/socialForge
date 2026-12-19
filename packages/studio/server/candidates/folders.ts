import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { FORMATS, type Candidate, type Format } from '../../shared/calendar'
import { readDatePrefix } from '../checks'
import type { ProjectConfig } from '../project'

/** From layout.json: a folder name that can be a post id. */
const POST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/

/** The states whose posts can still be scheduled, approved first. */
const SCHEDULABLE = ['approved', 'drafts'] as const

/** Every post id of the project, in any state, dated or not. */
export interface ProjectFolders {
  /** The undated posts of the approved and drafts states, as candidates. */
  undated: Candidate[]
  /** Every post id found in any state. */
  allIds: Set<string>
}

/** Read the post folders of a project. Reads only: nothing is moved or written. */
export async function readProjectFolders(config: ProjectConfig): Promise<ProjectFolders> {
  const allIds = new Set<string>()
  const undated: Candidate[] = []
  for (const state of ['drafts', 'approved', 'published'] as const) {
    const folder = config.states?.[state] ?? state
    for (const id of await listPostIds(join(config.contentDir, folder))) {
      allIds.add(id)
      // A dated folder is on the calendar; a malformed prefix is reported by the project source.
      if (state === 'published' || readDatePrefix(id).status !== 'undated') continue
      const cf = `${folder}/${id}`
      undated.push({ id, origin: 'folder', cf, state, ...(await readCopy(join(config.contentDir, cf), id)) })
    }
  }
  const rank = (candidate: Candidate) => SCHEDULABLE.indexOf(candidate.state as (typeof SCHEDULABLE)[number])
  undated.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
  return { undated, allIds }
}

/** The name (else the post id) and the contract `formats` of copy.json. */
async function readCopy(folder: string, id: string): Promise<{ name: string; formats?: Format[] }> {
  let copy: { name?: unknown; formats?: unknown } | undefined
  try {
    copy = JSON.parse(await readFile(join(folder, 'copy.json'), 'utf8'))
  } catch {
    copy = undefined
  }
  const name = typeof copy?.name === 'string' && copy.name.trim() !== '' ? copy.name : id
  const formats = validFormats(copy?.formats)
  return formats ? { name, formats } : { name }
}

export function validFormats(value: unknown): Format[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined
  return value.every((item) => (FORMATS as readonly unknown[]).includes(item)) ? (value as Format[]) : undefined
}

async function listPostIds(stateDir: string): Promise<string[]> {
  try {
    const entries = await readdir(stateDir, { withFileTypes: true })
    return entries
      .filter((entry) => entry.isDirectory() && POST_ID_PATTERN.test(entry.name))
      .map((entry) => entry.name)
      .sort()
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}
