/**
 * Whether a move is pushed after its commit: `never` (commit only), `ask` (commit, do not push,
 * say in one line on stderr the command that pushes) or `always` (ReelForge: commit and push; a
 * failing push leaves the move not saved, exit 1). The setting is the `push` option of
 * `gitTransition` (an app passes its own setting there), else the environment variable
 * FORGE_PUSH, else DEFAULT_PUSH. It is not a key of reelforge.toml.
 */

import { RepositoryError } from './errors.ts'

export const PUSH_MODES = ['never', 'ask', 'always'] as const
export type Push = (typeof PUSH_MODES)[number]

/** The variable of the setting. */
export const PUSH_VARIABLE = 'FORGE_PUSH'

/** The default, provisional until it is decided: the one constant to change. */
export const DEFAULT_PUSH: Push = 'ask'

/** The command that pushes the content repo, the one `ask` names. */
export const PUSH_COMMAND = 'forge-repository push'

const isPush = (value: string): value is Push => (PUSH_MODES as readonly string[]).includes(value)

/** The setting: `option`, else FORGE_PUSH, else DEFAULT_PUSH; a value that is none of the three
 * stops with one line. */
export function pushMode(option?: string, env: NodeJS.ProcessEnv = process.env): Push {
  if (option !== undefined) {
    if (isPush(option)) return option
    throw new RepositoryError(`the push setting is ${JSON.stringify(option)}: it is never, ask or always`)
  }
  const given = env[PUSH_VARIABLE]?.trim()
  if (!given) return DEFAULT_PUSH
  if (isPush(given)) return given
  throw new RepositoryError(`${PUSH_VARIABLE} is ${JSON.stringify(given)}: set it to never, ask or always`)
}

/** The line `ask` prints on stderr after the commit: the command that pushes `repo`. */
export function askLine(cf: string, repo: string): string {
  return `${cf}: committed, not pushed (push is ask): to push it, run ${PUSH_COMMAND} ${repo}`
}
