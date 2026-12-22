/**
 * The scenes of the reel of a post, in order, as ReelForge's engine models build them
 * (models/model.py `explained`, explainer, meme, promo, news-recap): only what the presenter track
 * reads of them, each scene's own fields (`pose`, `presenter`), in the right count and order.
 *
 * The models of a brand pack and its blocks are Python modules of ReelForge: they are not run
 * here. A post whose model is a brand pack's, or whose first slide is a block of the brand pack
 * (it may open the post in place of the cover), stops with one line.
 */

import { config as projectConfig, py, type Brand, type Config } from '../project/index.ts'
import { MediaGenError } from '../images/errors.ts'

/** The engine models, by the `format` of copy.json that picks them (and their names). */
export const ENGINE = ['explainer', 'meme', 'promo', 'news-recap']
/** The engine blocks, and those of them that can open the post in place of the cover. */
export const ENGINE_BLOCKS = ['cover', 'fact', 'image', 'list', 'number', 'photo', 'point', 'question', 'scene3d', 'who']
export const OPENS = ['image', 'scene3d']
/** The parts of a promotional post in copy.json, in their order: each one a slide. */
export const PROMO_PARTS = ['offer', 'proof', 'cta']
const POINT = 'point'
const POINT_THEMES = ['chiaro', 'nero', 'tenue']
const SIDES = ['destra', 'sinistra']
const COVER_THEME = 'lime'

/** The engine model of a post: the one of its `format`; without, the default model of the brand
 * pack or, when it has none, the model of the Page Type Preset. */
export function modelOf(post: py.PyDict, pack: Brand, config: Config): string {
  const format = post.get('format')
  if (typeof format === 'string' && ENGINE.includes(format)) return format
  const fallback = pack.default_model || config.preset.model
  if (Object.hasOwn(projectConfig.RENAMED_MODELS, fallback)) {
    throw new MediaGenError(`the model of a post without «format»: ${projectConfig.renamedModel(fallback)} in [models].default or [preset].model of brand.toml`)
  }
  if (ENGINE.includes(fallback)) return fallback
  if (pack.models !== null) {
    throw new MediaGenError(
      `«${fallback}» is a model of the brand pack ([models] of brand.toml), a Python module of ReelForge: the presenter track reads the reel of the engine models (${ENGINE.join(', ')}); run \`reelforge presenter-track\` for this post`,
    )
  }
  throw new MediaGenError(`the project lacks «${fallback}», the model of a post without «format» ([models].default of brand.toml, else the model of the Page Type Preset)`)
}

/** dict(slide), stopping on a slide that is not an object as ReelForge's models would. */
function dict(value: py.Py | undefined): py.PyDict {
  if (!py.isDict(value)) throw new MediaGenError(`a slide of the post is not an object: ${py.repr(value)}`)
  return new Map(value)
}

/** The closing block of the brand pack, as the last scene: none without one. */
function closing(pack: Brand): py.PyDict[] {
  return pack.closing ? [new Map<string, py.Py>([['kind', pack.closing]])] : []
}

/** The slides of an explainer: the cover, one per item of `slides` (a point, if it does not pick
 * another block), the closing block; a first slide of a block that can open the post is the
 * cover. */
export function explained(slides: py.Py[], pack: Brand): py.PyDict[] {
  const items = slides.map((slide) => new Map<string, py.Py>([['kind', POINT], ...dict(slide)]))
  let cover: py.PyDict = new Map<string, py.Py>([['kind', 'cover']])
  if (items.length) {
    const kind = items[0]!.get('kind')
    if (typeof kind === 'string' && !ENGINE_BLOCKS.includes(kind) && pack.blocks !== null) {
      throw new MediaGenError(
        `the first slide of the post is «${kind}», a block of the brand pack, a Python module of ReelForge: whether it opens the post is not known here; run \`reelforge presenter-track\` for this post`,
      )
    }
    if (typeof kind === 'string' && OPENS.includes(kind)) {
      cover = new Map(items.shift()!)
      cover.set('cover', true)
      cover.set('theme', COVER_THEME)
    }
  }
  const middle = items.map((slide, n) => {
    const scene = new Map<string, py.Py>([['side', SIDES[n % 2]!]])
    for (const [key, value] of slide) scene.set(key, value)
    scene.set('theme', POINT_THEMES[n % 3]!)
    return scene
  })
  return [cover, ...middle, ...closing(pack)]
}

/** The slide of a news item: a point with the headline as title, the line as text and the
 * source, tagged with the site of the source unless the item picks its own tag. */
export function newsSlide(item: py.Py | undefined): py.PyDict {
  const news = dict(item)
  const slide = new Map<string, py.Py>()
  let site = ''
  try {
    site = new URL(py.str(news.get('source') ?? '')).hostname
  } catch {
    site = ''
  }
  slide.set('tag', site.replace(/^www\./, ''))
  for (const [key, value] of news) if (!['headline', 'line', 'kind'].includes(key)) slide.set(key, value)
  slide.set('title', news.get('headline') ?? '')
  slide.set('text', news.get('line') ?? '')
  return slide
}

const list = (value: py.Py | undefined): py.Py[] => (py.isList(value) ? value : [])

/** The scenes of the reel of `post`, composed from copy.json. */
export function reel(post: py.PyDict, pack: Brand, config: Config): py.PyDict[] {
  const model = modelOf(post, pack, config)
  if (model === 'meme') {
    return [new Map<string, py.Py>([['kind', 'image'], ['image', post.get('image') ?? ''], ['title', post.get('setup') ?? '']]), ...closing(pack)]
  }
  if (model === 'promo') return explained(PROMO_PARTS.filter((part) => post.has(part)).map((part) => post.get(part)!), pack)
  if (model === 'news-recap') return explained(list(post.get('news')).map(newsSlide), pack)
  return explained(list(post.get('slides')), pack)
}
