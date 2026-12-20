import { candidatesConfigFromEnv } from '../candidates/config'
import { datedFoldersFromEnv, projectConfigFromEnv } from '../config'
import type { PlanningConfig } from './targets'

/**
 * Editing the plan (dates, drag and drop, approvals) is on whenever there is
 * a project to write to: without `STUDIO_CONTENT` there is nothing to edit.
 * What may not move (published, queued and processing, ambiguous or stale
 * items) is refused by the planner's own guards, not by a mode.
 */
export function planningConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): PlanningConfig | undefined {
  const project = projectConfigFromEnv(env, cwd)
  if (!project) return
  const datedFolders = datedFoldersFromEnv(env, cwd)
  const draftFolders = datedFoldersFromEnv({ STUDIO_DATED_FOLDERS: env.STUDIO_DRAFT_FOLDERS }, cwd)
  if (draftFolders.some((folder) => folder.state || datedFolders.some((dated) => dated.dir === folder.dir))) {
    throw new Error('STUDIO_DRAFT_FOLDERS must use separate <format>=<folder> entries')
  }
  return { project, datedFolders, draftFolders, rendersDir: candidatesConfigFromEnv(env, cwd).rendersDir }
}
