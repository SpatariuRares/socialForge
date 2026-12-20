import { candidatesConfigFromEnv } from '../candidates/config'
import { datedFoldersFromEnv, projectConfigFromEnv } from '../config'
import type { PlanningConfig } from './targets'

/** Planning is opt-in. A queue or a renders folder alone never grants local write access. */
export function planningConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): PlanningConfig | undefined {
  if (env.STUDIO_EDIT_PLAN !== '1') return
  const project = projectConfigFromEnv(env, cwd)
  if (!project) throw new Error('STUDIO_EDIT_PLAN requires STUDIO_CONTENT')
  const datedFolders = datedFoldersFromEnv(env, cwd)
  const draftFolders = datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: env.STUDIO_DRAFT_FOLDERS }, cwd)
  if (draftFolders.some((folder) => folder.state || datedFolders.some((dated) => dated.dir === folder.dir))) {
    throw new Error('STUDIO_DRAFT_FOLDERS must use separate <format>=<folder> entries')
  }
  return { project, datedFolders, draftFolders, rendersDir: candidatesConfigFromEnv(env, cwd).rendersDir }
}
