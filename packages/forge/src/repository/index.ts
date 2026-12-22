/**
 * @social-forge/repository: the content repo with the system git (ReelForge 0.16.0's
 * repository.py and the git part of states.py): `gitTransition`, the `onTransition` of
 * packages/content that commits a move (and pushes it, by the push setting); `tracked`, `commit`,
 * `push`, `commitAndPush`; where git is (`systemGit`); the command `forge-repository push`.
 */

export { main, USAGE, type Io, type Place } from './cli.ts'
export { RepositoryError } from './errors.ts'
export { CONFIGURED, fixedGit, knownFolders, NO_GIT, systemGit, type GitLookup, type GitOptions } from './git.ts'
export { askLine, DEFAULT_PUSH, PUSH_COMMAND, PUSH_MODES, PUSH_VARIABLE, pushMode, type Push } from './push.ts'
export { BRANCH, commit, commitAndPush, push, runGit, tracked, type Git, type GitRunner, type Ran } from './repository.ts'
export { gitTransition, type Moved, type TransitionOptions } from './transition.ts'
