/**
 * The post composed by its model from copy.json and the facts (ReelForge's content.py): only
 * what every model shares lives here; the fields, compose step and problems of each model live
 * in its module.
 */

import { paths, pypath } from '@social-forge/project'
import { readJson } from './files.ts'
import { allModels, modelOf } from './models/index.ts'
import { firstScene as modelFirstScene } from './models/model.ts'
import { min, type Num, type PyDict } from './py.ts'
import type { Scope } from './scope.ts'

/** How long the first scene of the reel lasts, in seconds, from copy.json (even uncomposed): the
 * block of the first scene of its model says it. Without copy.json (null) the shortest among the
 * models, which fits every reel. */
export function firstScene(copy: PyDict | null, scope: Scope): Num {
  if (copy === null) return allModels(scope).map((model) => modelFirstScene(model, new Map(), scope)).reduce((low, seconds) => min(low, seconds))
  return modelFirstScene(modelOf(copy, scope), copy, scope)
}

/** copy.json completed by its model with the facts, both in the post folder (in `folder` or,
 * without, in the project content): the variables of the models and the caption. With `copy`,
 * that one in place of copy.json. */
export function composed(cf: string, scope: Scope, folder: string | null = null, copy: PyDict | null = null): PyDict {
  const saved = paths.postFolder(scope.config, cf, folder ?? scope.config.content)
  if (copy === null) return composedIn(cf, saved, scope)
  return modelOf(copy, scope).compose(cf, saved, copy, scope)
}

/** Compose post `cf` directly from its known `folder`. */
export function composedIn(cf: string, folder: string, scope: Scope): PyDict {
  const copy = readJson(pypath.join(folder, 'copy.json')) as PyDict
  return modelOf(copy, scope).compose(cf, folder, copy, scope)
}
