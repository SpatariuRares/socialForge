/**
 * The `onTransition` of packages/content with the system git: what ReelForge's states.py does
 * after a move in a content folder that is a git repo of its own. `tracked` of the old folder
 * (`<from>/<post>`) decides the paths: both folders, or only the new one for a draft git never
 * tracked; then the commit of those paths alone with `<post>: approved` or `<post>: published`;
 * then, by the push setting (push.ts), the push to `main` of origin (`always`, ReelForge), none
 * (`never`), or none and one line on stderr with the command that pushes (`ask`).
 *
 * It returns null when the move is saved, otherwise why not: content prints
 * `<post>: moved to <state>/, but not saved (<why>): save it by hand` and exits 1, the folder
 * moved, as ReelForge does.
 */

import { RepositoryError } from './errors.ts'
import { NO_GIT, systemGit, type GitLookup } from './git.ts'
import { askLine, pushMode, type Push } from './push.ts'
import { commit, push as pushRepo, tracked, type GitRunner } from './repository.ts'

/** What packages/content hands over after a move (its `Transition`, the fields used here). */
export interface Moved {
  cf: string
  repo: string
  old: string
  new: string
  message: string
}

export interface TransitionOptions {
  /** The push setting, over FORGE_PUSH (push.ts). */
  push?: Push | string
  /** The configured path of git, over FORGE_GIT. */
  git?: string
  /** The environment of git and of the settings (process.env). */
  env?: NodeJS.ProcessEnv
  /** How git is found and run: the system's unless a test gives its own. */
  lookup?: GitLookup
  run?: GitRunner
  /** Where the line of `ask` goes (stderr). */
  say?: (line: string) => void
}

/** The onTransition that commits (and pushes, by the setting) with the system git. */
export function gitTransition(options: TransitionOptions = {}): (event: Moved) => Promise<string | null> {
  const env = options.env ?? process.env
  const lookup = options.lookup ?? systemGit({ env, ...(options.git !== undefined ? { git: options.git } : {}) })
  const say = options.say ?? ((line: string) => void process.stderr.write(line + '\n'))
  return async (event) => {
    let mode: Push
    let path: string | null
    try {
      mode = pushMode(options.push, env)
      path = await lookup()
    } catch (error) {
      if (error instanceof RepositoryError) return error.message
      throw error
    }
    if (path === null) return NO_GIT
    const git = { path, env, ...(options.run ? { run: options.run } : {}) }
    // A draft never committed is unknown to git: only the new folder goes into the commit.
    const paths = (await tracked(git, event.repo, event.old)) ? [event.old, event.new] : [event.new]
    const failed = await commit(git, event.repo, paths, event.message)
    if (failed !== null) return failed
    if (mode === 'never') return null
    if (mode === 'ask') {
      say(askLine(event.cf, event.repo))
      return null
    }
    return pushRepo(git, event.repo)
  }
}
