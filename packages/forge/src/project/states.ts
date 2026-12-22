/**
 * The states of a post: draft, approved, published, one folder of content/ per state, the names
 * from `[states]` of reelforge.toml (ReelForge's states.py, the state folders only: moving a
 * post and its commit stay in ReelForge).
 *
 * A post that does not exist, that is in no state or in more than one, or an unsafe identifier
 * (facts.postIdProblem), stops with `StateError`, which says why.
 */

import { states, type Config } from './config.ts'
import { postIdProblem } from './facts.ts'
import { isDir, join } from './pypath.ts'

/** The post does not exist, is in no state or in more than one, or the identifier is not safe:
 * the message says why. */
export class StateError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StateError'
  }
}

/** The state folder of the post `name` in `content` (the project content, without): the one
 * state it is in. */
export function stateOf(config: Config, name: string, content: string = config.content): string {
  const all = states(config)
  // Before any folder: «""», «..» or «../x» would leave the state of the post.
  const problem = postIdProblem(name)
  if (problem) throw new StateError(problem)
  const found = all.filter((state) => isDir(join(content, state, name)))
  if (found.length === 0) throw new StateError(`${name}: not in any state of ${content} (${all.join(', ')})`)
  if (found.length > 1) {
    const folders = found.map((state) => join(content, state, name)).join(', ')
    throw new StateError(`${name}: in more than one state (${folders}): keep a single folder`)
  }
  return found[0]!
}

/** Whether the post in `state` already is in `target` or a later state. */
export function reached(config: Config, state: string, target: string): boolean {
  const all = states(config)
  return all.indexOf(state) >= all.indexOf(target)
}
