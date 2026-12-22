/**
 * The moves of a post between its states (ReelForge's states.py `approve` and `mark_published`):
 * from the drafts to the approved, to the published from the approved or from the drafts (a post
 * published by hand). They move the folder and nothing else: no git here. Where ReelForge
 * commits and pushes the move (repository.commit_and_push, when content/ is a git repo of its
 * own), this package calls the `onTransition` hook the repository package will plug in; without
 * a hook, a move in a repo is reported as not saved.
 *
 * A command already done (the post is in that state or a later one) does nothing and does not
 * fail; a post that does not exist, is in no state or in more than one, or an unsafe identifier,
 * stops with StateError and moves nothing.
 */

import { mkdirSync, renameSync } from 'node:fs'
import { pypath, states as projectStates, type Config } from '@social-forge/project'

export const { StateError } = projectStates
export const NOT_COMMITTED = 'not committed: the content folder is not a git repo of its own, commit it by hand'
/** Why a move in a repo is not saved when no repository is plugged in. */
export const NO_REPOSITORY = 'no repository is plugged in to commit and push it'

/** A move done, handed to the repository to save: the post, the state folders it left and
 * reached, the content folder (the repo), the folder of the post now, the paths ReelForge commits
 * (relative to the repo: `<from>/<cf>` and `<to>/<cf>`) and the commit message ReelForge writes
 * (`<cf>: approved`, `<cf>: published`). */
export interface Transition {
  cf: string
  from: string
  to: string
  verb: 'approved' | 'published'
  repo: string
  folder: string
  old: string
  new: string
  message: string
}

/** Saves a move in the content repo: null when saved, otherwise why not (the folder stays moved
 * and is saved by hand). It decides which paths go into the commit (ReelForge commits only the
 * new folder of a draft git never tracked). */
export type OnTransition = (event: Transition) => string | null | Promise<string | null>

/** How a command went: the folder of the post afterwards, whether it moved it, and why it is
 * not saved (`unsaved`) or not committed (`committed: false`, content/ is not a repo). */
export interface Move {
  folder: string
  done: boolean
  unsaved: string | null
  committed: boolean
}

/** One line for whoever ran the command. */
export function note(move: Move, name: string): string {
  const state = pypath.name(pypath.parent(move.folder))
  if (!move.done) return `${name}: already in ${state}/, nothing to do`
  if (move.unsaved) return `${name}: moved to ${state}/, but not saved (${move.unsaved}): save it by hand`
  if (!move.committed) return `${name}: moved to ${state}/, ${NOT_COMMITTED}`
  return `${name}: moved to ${state}/`
}

/** Takes the post `name` from the drafts to the approved, in `content`. */
export function approve(config: Config, name: string, content: string = config.content, onTransition: OnTransition | null = null): Promise<Move> {
  return advance(config, name, config.approved, 'approved', content, onTransition)
}

/** Takes the post `name`, just published, to the published: from the approved, or from the
 * drafts if it went out without approval. */
export function markPublished(config: Config, name: string, content: string = config.content, onTransition: OnTransition | null = null): Promise<Move> {
  return advance(config, name, config.published, 'published', content, onTransition)
}

async function advance(config: Config, name: string, target: string, verb: Transition['verb'], content: string, onTransition: OnTransition | null): Promise<Move> {
  const state = projectStates.stateOf(config, name, content)
  const folder = pypath.join(content, state, name)
  if (projectStates.reached(config, state, target)) return { folder, done: false, unsaved: null, committed: true }
  const old = `${state}/${name}`
  const now = `${target}/${name}`
  const isRepo = pypath.exists(pypath.join(content, '.git'))
  // (content / target).mkdir(exist_ok=True)
  if (!pypath.isDir(pypath.join(content, target))) mkdirSync(pypath.join(content, target))
  const after = pypath.join(content, now)
  renameSync(folder, after)
  if (!isRepo) return { folder: after, done: true, unsaved: null, committed: false }
  const event: Transition = { cf: name, from: state, to: target, verb, repo: content, folder: after, old, new: now, message: `${name}: ${verb}` }
  const unsaved = onTransition ? await onTransition(event) : NO_REPOSITORY
  return { folder: after, done: true, unsaved, committed: true }
}
