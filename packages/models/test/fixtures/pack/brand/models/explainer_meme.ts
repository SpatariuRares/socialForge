// The explainer that also takes the brand pack's «meme» slide: the built-in explainer with one
// more kind, composed with the same rules.
import { EXPLAINER, EXPLAINER_FIELDS, model, requireFields, withSlides, py, type PyDict, type Scope } from '@social-forge/models'

function compose(cf: string, saved: string, copy: PyDict, scope: Scope): PyDict {
  requireFields(cf, copy, EXPLAINER_FIELDS, scope)
  return withSlides(MODEL, saved, copy, py.item(copy, 'slides'), py.get(copy, 'reel_seconds'), scope)
}

export const MODEL = model({ ...EXPLAINER, name: 'explainer-meme', compose, kinds: [...EXPLAINER.kinds, 'meme'] })
