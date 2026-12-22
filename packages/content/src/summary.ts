/**
 * What the Handoff and the reports say of the creative choices of a post (ReelForge's
 * content.py `creative_summary` and `slide_kinds`): the model, the composed hook, the outfit and
 * the kinds of the carousel slides.
 */

import { hookText, modelOf, ModelsError, PyException, type Model, type PyDict, type Scope } from '@social-forge/models'
import { py, type Presenter } from '@social-forge/project'

/** The outfit of the post: its own `outfit`, otherwise the base outfit of the presenter; null
 * without either (ReelForge's presenter.outfit_of; packages/presenter has the same, with the
 * image libraries this package does not need). */
export function outfitOf(post: PyDict, presenter: Presenter | null): string | null {
  const own = post.get('outfit')
  if (py.truthy(own)) return own as string
  return presenter ? presenter.base_outfit : null
}

/** Whether `error` is the Python exception `type` (or one of its subclasses `also`). */
export const raised = (error: unknown, ...types: string[]): boolean => error instanceof PyException && types.includes(error.type)

/** The block names of the carousel in order; empty when the carousel cannot be built (a KeyError
 * or IndexError of the model) or, if `carouselOptional`, when the model says it has none
 * (ValueError). */
export function slideKinds(post: PyDict, model: Model, scope: Scope, carouselOptional = false): string[] {
  try {
    return model.carousel(post, scope).map((slide) => {
      if (!slide.has('kind')) throw new PyException('KeyError', "'kind'")
      return slide.get('kind') as string
    })
  } catch (error) {
    if (raised(error, 'KeyError', 'IndexError')) return []
    if (raised(error, 'ValueError') && carouselOptional) return []
    throw error
  }
}

/** The model name, the composed hook, the outfit and the slide kinds of `post`. */
export function creativeSummary(post: PyDict, scope: Scope, model: Model | null = null, carouselOptional = false): { model: string; hook: string; outfit: string | null; slides: string[] } {
  const resolved = model ?? modelOf(post, scope)
  const composedHook = post.get('hook_text')
  return {
    model: resolved.name,
    hook: py.truthy(composedHook) ? (composedHook as string) : hookText(py.str(py.truthy(post.get('hook')) ? post.get('hook') : '')),
    outfit: outfitOf(post, scope.brand.presenter),
    slides: slideKinds(post, resolved, scope, carouselOptional),
  }
}

export { ModelsError }
