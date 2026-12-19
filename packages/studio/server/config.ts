import { resolve } from 'node:path'
import type { PostState, ProjectConfig } from './project'
import type { SameThemeConfig } from './signals/sameTheme'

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
 * The same-theme signal, from environment variables:
 *
 * - `STUDIO_IDEAS`: the Markdown ideas file that gives posts their themes,
 *   absolute or relative to the working directory;
 * - `STUDIO_SAME_THEME_DAYS`: posts sharing a theme fewer than this many days
 *   apart are flagged (default 3).
 *
 * Returns undefined when no ideas file is configured.
 */
export function sameThemeConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): SameThemeConfig | undefined {
  const ideas = env.STUDIO_IDEAS?.trim()
  if (!ideas) return undefined

  const rawDays = env.STUDIO_SAME_THEME_DAYS?.trim()
  const days = rawDays ? Number(rawDays) : 3
  if (!Number.isInteger(days) || days < 1) {
    throw new Error(`STUDIO_SAME_THEME_DAYS must be a positive whole number of days, got "${rawDays}"`)
  }
  return { ideasFile: resolve(cwd, ideas), days }
}
