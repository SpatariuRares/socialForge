import { join } from 'node:path'
import type { CalendarProblem, Candidate, Format } from '../../../shared/calendar'
import { readDatePrefix, validFormats } from '../checks'
import { readJson, readText } from '../../fs'
import { listPostIds, type ProjectConfig } from '../project'


/** The states whose posts can still be scheduled, approved first. */
const SCHEDULABLE = ['approved', 'drafts'] as const

/** Every post id of the project, in any state, dated or not. */
export interface ProjectFolders {
  /** The undated posts of the approved and drafts states, as candidates. */
  undated: Candidate[]
  /** Every post id found in any state, but the undated folders without copy.json. */
  allIds: Set<string>
  /** The undated folders of the approved and drafts states that have no copy.json. */
  problems: CalendarProblem[]
}

/** Read the post folders of a project. Reads only: nothing is moved or written. */
export async function readProjectFolders(config: ProjectConfig): Promise<ProjectFolders> {
  const allIds = new Set<string>()
  const undated: Candidate[] = []
  const problems: CalendarProblem[] = []
  for (const state of ['drafts', 'approved', 'published'] as const) {
    const folder = config.states?.[state] ?? state
    for (const id of await listPostIds(join(config.contentDir, folder))) {
      // A dated folder is on the calendar; a malformed prefix is reported by the project source.
      if (state === 'published' || readDatePrefix(id).status !== 'undated') {
        allIds.add(id)
        continue
      }
      const cf = `${folder}/${id}`
      // A folder without copy.json (an empty folder) is not a post yet: a brief may still name its id.
      if ((await readText(join(config.contentDir, cf, 'copy.json'))) === undefined) {
        problems.push({ source: 'candidates', path: cf, message: 'no copy.json' })
        continue
      }
      allIds.add(id)
      undated.push({ id, origin: 'folder', cf, state, ...(await readCopy(join(config.contentDir, cf), id)) })
    }
  }
  const rank = (candidate: Candidate) => SCHEDULABLE.indexOf(candidate.state as (typeof SCHEDULABLE)[number])
  undated.sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id))
  return { undated, allIds, problems }
}

/** The name (else the post id), the contract `formats` and the `hook` of copy.json. */
async function readCopy(folder: string, id: string): Promise<{ name: string; formats?: Format[]; hook?: string }> {
  const copy = (await readJson(join(folder, 'copy.json'))) as { name?: unknown; formats?: unknown; hook?: unknown } | undefined
  const name = typeof copy?.name === 'string' && copy.name.trim() !== '' ? copy.name : id
  const formats = validFormats(copy?.formats)
  const hook = typeof copy?.hook === 'string' && copy.hook.trim() !== '' ? copy.hook.trim() : undefined
  return { name, ...(formats && { formats }), ...(hook && { hook }) }
}
