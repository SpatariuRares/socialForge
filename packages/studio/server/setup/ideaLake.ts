/**
 * The paths the Idea Lake reads and writes, for each profile: the vault root
 * (where wikilinks are rewritten), the ideas folder, the script folders of
 * reels and carousels and their templates (`IDEA_LAKE_PATHS`).
 *
 * A profile made in Studio keeps them in its `ideaLake` and is read through
 * the same settings an environment setup writes (`settingsOf`), so both
 * come from `ideaLakeFromEnv`. `STUDIO_IDEAS` gives the ideas folder: a setup
 * that had only the ideas settings keeps working and has it already. An
 * ideas file (a single Markdown note) still gives the posts their themes but
 * is no ideas folder.
 */
import { resolve } from 'node:path'
import { IDEA_LAKE_PATHS, type IdeaLakePaths, type IdeaLakePathsState } from '../../shared/setup'
import { sendJson, type AreaRoutes } from '../http'
import { isFolder } from './detect'

/** The Idea Lake paths of a profile's settings, absolute; relative ones resolve against `cwd`. */
export async function ideaLakeFromEnv(env: NodeJS.ProcessEnv, cwd: string): Promise<IdeaLakePaths> {
  const paths: IdeaLakePaths = {}
  for (const { key, variable } of IDEA_LAKE_PATHS) {
    const value = env[variable]?.trim()
    if (!value) continue
    const path = resolve(cwd, value)
    if (key === 'ideas' && !(await isFolder(path))) continue
    paths[key] = path
  }
  return paths
}

/** `GET /api/ideas/paths`: the profile's Idea Lake paths, `{}` when none is set. */
export function ideaLakePathsRoutes(paths: IdeaLakePaths): AreaRoutes {
  return async (request, response, url) => {
    if (url.pathname !== '/api/ideas/paths' || request.method !== 'GET') return false
    const state: IdeaLakePathsState = { paths: { ...paths } }
    sendJson(response, 200, state)
    return true
  }
}
