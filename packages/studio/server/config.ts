import { resolve } from 'node:path'
import type { PostState, ProjectConfig } from './project'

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
 * The Instagram source, from environment variables:
 *
 * - `STUDIO_INSTAGRAM_TOKEN`: an Instagram User access token (Instagram API
 *   with Instagram Login); without it the source is skipped;
 * - `STUDIO_TIMEZONE`: the IANA time zone that gives a media its day,
 *   defaulting to the system's.
 */
export function instagramConfigFromEnv(env: NodeJS.ProcessEnv): { token: string; timeZone?: string } | undefined {
  const token = env.STUDIO_INSTAGRAM_TOKEN?.trim()
  if (!token) return undefined
  const timeZone = env.STUDIO_TIMEZONE?.trim()
  return timeZone ? { token, timeZone } : { token }
}
