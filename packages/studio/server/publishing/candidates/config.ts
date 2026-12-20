import { resolve } from 'node:path'

export interface CandidatesConfig {
  /** The ReelForge renders folder, where Post briefs and Batch plans live. */
  rendersDir?: string
}

/**
 * The optional ReelForge integration of the candidates, from
 * `STUDIO_RENDERS`: the renders folder (`[folders] renders` of
 * reelforge.toml), absolute or relative to the working directory.
 */
export function candidatesConfigFromEnv(env: NodeJS.ProcessEnv, cwd: string): CandidatesConfig {
  const renders = env.STUDIO_RENDERS?.trim()
  return renders ? { rendersDir: resolve(cwd, renders) } : {}
}
