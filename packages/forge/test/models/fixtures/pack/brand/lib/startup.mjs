// What the «startup» model composes: copy.json with the hook text, once its slides are known kinds.
import { hookText, ModelsError, py } from '@social-forge/models'

export const KINDS = ['hook', 'who']
export const REEL = [new Map([['kind', 'hook']]), new Map([['kind', 'closing']])]

export function composed(cf, saved, copy) {
  const unknown = py.iter(py.item(copy, 'slides')).filter((slide) => !KINDS.includes(py.get(slide, 'kind')))
  if (unknown.length) throw new ModelsError(`copy.json of ${cf}: ${unknown.length} slides of unknown kind`)
  return py.merged(copy, { hook_text: hookText(py.item(copy, 'hook')) })
}
