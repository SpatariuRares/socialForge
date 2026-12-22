/**
 * The models (ReelForge's models/__init__.py): how a post becomes a sequence of blocks of the
 * catalog, in the carousel and in the reel. ENGINE has the built-in models by the `format` of
 * copy.json that picks them, the only place a `format` picks a model; their names are reserved.
 * The montage (ReelForge d3bcfa5) is a reel of the author's footage, which builds its own reel
 * Scene Plan (Model.reelPlan) and mixes at -14 LUFS (Model.loudness).
 * A post without `format` uses the default model of the brand pack or, without one, the model of
 * the Page Type Preset (modelOf).
 */

import { config } from '../../project/index.ts'
import { ModelsError } from '../errors.ts'
import { get, hashable, type PyDict } from '../py.ts'
import type { Scope } from '../scope.ts'
import * as explainer from './explainer.ts'
import * as meme from './meme.ts'
import * as montage from './montage.ts'
import * as newsRecap from './news-recap.ts'
import * as promo from './promo.ts'
import type { Model } from './model.ts'

/** The `format` of copy.json that picks the explainer model. */
export const EXPLAINER = explainer.FORMAT
/** The parts of a promotional post in copy.json, in their order: each one a slide. */
export const PROMO_PARTS = promo.PARTS
export const EXPLAINER_MODEL = explainer.MODEL
/** The built-in models, by the `format` of copy.json that picks them. */
export const ENGINE: ReadonlyMap<string, Model> = new Map([explainer, meme, promo, newsRecap, montage].map((module) => [module.FORMAT, module.MODEL]))

/** The models of the project: those of the brand pack, then the explainer. */
export function allModels(scope: Scope): Model[] {
  return [...(scope.brand.models ? scope.models : []), EXPLAINER_MODEL]
}

/** The model of a post, from copy.json (even uncomposed): the built-in model of its `format`;
 * without, the default model of the brand pack (`[models].default`) or, when it has none, the
 * model of the Page Type Preset. */
export function modelOf(post: PyDict, scope: Scope): Model {
  const format = get(post, 'format')
  hashable(format)
  if (typeof format === 'string' && ENGINE.has(format)) return ENGINE.get(format)!
  const fallback = scope.brand.default_model || scope.config.preset.model
  if (Object.hasOwn(config.RENAMED_MODELS, fallback)) {
    throw new ModelsError(`the model of a post without «format»: ${config.renamedModel(fallback)} in [models].default or [preset].model of brand.toml`)
  }
  for (const model of [...allModels(scope), ...ENGINE.values()]) if (model.name === fallback) return model
  throw new ModelsError(`the project lacks «${fallback}», the model of a post without «format» ([models].default of brand.toml, else the model of the Page Type Preset)`)
}
