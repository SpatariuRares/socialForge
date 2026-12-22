// «scheda» («card»), the model of ReelForge's test brand pack (tests/fixture/brand/models/scheda.py)
// in TypeScript: the card of a company with the blocks the explainer does not use (who, number,
// fact, photo, question, list). The carousel has the cover and the slides of copy.json, with their
// backgrounds; the reel the cover and who. It imports only the public API.
import { bySource, captionProblems, check, hookText, hostname, joinPath, model, ModelsError, problemsOf, py, readJson, slideThemes, type Py, type PyDict, type Scope } from '@social-forge/models'

// The texts the copy.json of a card always has.
const FIELDS = ['hook', 'emoji', 'what', 'slides']
// The blocks the slides of copy.json can pick.
const KINDS = ['who', 'number', 'fact', 'photo', 'question', 'list']

function compose(cf: string, folder: string, copy: PyDict, scope: Scope): PyDict {
  const missing = FIELDS.filter((field) => !py.truthy(py.get(copy, field)))
  if (missing.length) throw new ModelsError(`copy.json of ${cf} without ${missing.join(', ')}`)
  const known = readJson(joinPath(folder, 'facts.json'))
  const post = py.merged({ name: py.item(known, 'name'), research: py.get(known, 'research', [])!, photos: py.get(known, 'photos', [])!, what_key: '' }, py.mapping(copy))
  const slides = py.iter(py.item(post, 'slides')).map((slide) => py.dict(slide))
  const research = bySource(py.item(post, 'research'))
  const problems: string[] = []
  slides.forEach((slide, index) => {
    const where = `slide ${index + 1} (${py.str(py.get(slide, 'kind'))})`
    if (!py.contains(KINDS, py.get(slide, 'kind') ?? null)) {
      problems.push(`${where}: unknown kind, they are ${KINDS.join(', ')}`)
      return
    }
    problems.push(...problemsOf(scope.catalog.get(py.item(slide, 'kind')), slide, check(scope, where, research, { photos: py.item(post, 'photos') as Py[] })))
  })
  if (problems.length) throw new ModelsError(`the slides of ${cf} do not work:\n` + problems.join('\n'))
  slideThemes(slides, scope).forEach((theme, n) => slides[n]!.set('theme', theme))
  post.set('slides', slides)
  post.set('hook_text', hookText(py.item(post, 'hook')))
  if (!py.contains(post, 'caption')) post.set('caption', caption(post, known, scope))
  const found = captionProblems(py.item(post, 'caption'), known, scope)
  if (found.length) throw new ModelsError(`the caption of ${cf} does not work:\n` + found.join('\n'))
  return post
}

// The caption of a card without its own: hook, what it does, the website, then closing and
// hashtags of the brand pack; without emoji, if the brand pack wants none.
function caption(post: PyDict, facts: Py, scope: Scope): string {
  const texts = scope.texts
  const host = py.truthy(py.get(facts, 'site')) ? (hostname(py.item(facts, 'site')) ?? '') : ''
  const site = host.startsWith('www.') ? host.slice(4) : host
  const parts = [
    texts.emoji ? `${py.str(py.item(post, 'hook_text'))} ${py.str(py.item(post, 'emoji'))}` : py.item(post, 'hook_text'),
    py.item(post, 'what'),
    site && texts.emoji ? `🔗 ${site}` : site,
    texts.closing,
    texts.hashtags.join(' '),
  ]
  return py.join('\n\n', parts.filter((part) => py.truthy(part)))
}

export const MODEL = model({
  name: 'scheda',
  carousel: (post) => [new Map([['kind', 'cover']]), ...(py.iter(py.item(post, 'slides')) as PyDict[])],
  reel: () => [new Map([['kind', 'cover']]), new Map([['kind', 'who']])],
  compose,
  kinds: KINDS,
})
