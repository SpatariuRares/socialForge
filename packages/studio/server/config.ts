import { resolve } from 'node:path'
import type { PostState, ProjectConfig } from './project'
import type { QueueConfig } from './sources/queue'

const STATE_VARIABLES: Record<PostState, string> = {
  drafts: 'STUDIO_STATE_DRAFTS',
  approved: 'STUDIO_STATE_APPROVED',
  published: 'STUDIO_STATE_PUBLISHED',
}

/**
 * The project Studio reads, from environment variables:
 *
 * - `STUDIO_CONTENT`: the project's content folder (required to show posts),
 *   absolute or relative to the working directory;
 * - `STUDIO_STATE_DRAFTS`, `STUDIO_STATE_APPROVED`, `STUDIO_STATE_PUBLISHED`:
 *   the state folder names, when the project renames them.
 *
 * Returns undefined when no project is configured.
 */
export function projectConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): ProjectConfig | undefined {
  const content = env.STUDIO_CONTENT?.trim()
  if (!content) return undefined

  const states: ProjectConfig['states'] = {}
  for (const [state, variable] of Object.entries(STATE_VARIABLES) as [PostState, string][]) {
    const folder = env[variable]?.trim()
    if (folder) states[state] = folder
  }
  return { contentDir: resolve(cwd, content), states }
}

/**
 * The publishing queue Studio reads, from `STUDIO_QUEUE`: the folder holding
 * the queue's `manifest.json` and `published.json` (one account), absolute or
 * relative to the working directory. Returns undefined when it is not set.
 */
export function queueConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): QueueConfig | undefined {
  const dir = env.STUDIO_QUEUE?.trim()
  return dir ? { dir: resolve(cwd, dir) } : undefined
}
