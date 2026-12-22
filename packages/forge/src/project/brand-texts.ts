/**
 * The text part of the brand pack: the `[texts]` table of brand.toml (ReelForge's
 * brand_texts.py). The engine has no texts of its own for the captions: hashtags, caption
 * closing, emoji, phrases to avoid and voice all come from here.
 *
 *     [texts]
 *     hashtags = ["#one", "#two"]       # fixed, at the end of every caption the engine composes
 *     closing = "Follow us!"            # the line before the hashtags
 *     emoji = true                      # false: no emoji in the captions
 *     avoid = ["outdated phrase"]       # phrases that never go out, ignoring case
 *     voice = "voice.md"                # voice and tone, relative to the brand pack
 *     rules = ["package.module"]        # optional: the extra rules of the brand pack
 *
 * `rules` names Python modules of the brand pack: they are read as names and checked in shape,
 * never imported here (they run in ReelForge).
 */

import { filled, isList, oserror, type Py, type PyDict } from './py.ts'
import { isFile, join, readText } from './pypath.ts'
import { isHashtag } from './texts.ts'
import { loads, TOMLDecodeError } from './toml.ts'

export const FILE = 'brand.toml'
/** The functions a rules module can have: it needs at least one. */
export const HOOKS = ['hashtags', 'caption_problems']

/** The brand pack is missing, unreadable or lacks a field: the message says which. (Not a
 * ConfigError, as in ReelForge.) */
export class BrandError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BrandError'
  }
}

/** The texts, with the fields of ReelForge's Texts in their order; `rules` holds the module
 * names, as written. */
export interface Texts {
  hashtags: string[]
  closing: string
  emoji: boolean
  avoid: string[]
  voice: string
  rules: string[]
}

/** The text part of the brand pack in `folder`. */
export function load(folder: string): Texts {
  const file = join(folder, FILE)
  let data: PyDict
  try {
    data = loads(readText(file))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new BrandError(`${file} is missing: the brand pack declares its texts there`)
    if (error instanceof TOMLDecodeError) throw new BrandError(`${file}: not valid TOML (${error.message})`)
    // Any other OSError: ReelForge stops with a traceback.
    if ((error as NodeJS.ErrnoException).code) throw new BrandError(`${file}: cannot be read (${oserror(error, file)})`)
    throw error
  }
  const found = data.get('texts')
  const texts: PyDict = found instanceof Map ? found : new Map()
  const fail = (key: string, meaning: string): BrandError => new BrandError(`${file}: texts.${key} is ${meaning}`)
  const strings = (key: string, meaning: string, required = true): string[] => {
    const value: Py | undefined = texts.has(key) ? texts.get(key) : required ? null : []
    if (!isList(value) || !value.every(filled)) throw fail(key, `${meaning}, a list of non-empty strings`)
    return [...(value as string[])]
  }
  const hashtags = strings('hashtags', 'the fixed hashtags')
  if (hashtags.length === 0 || !hashtags.every(isHashtag)) throw fail('hashtags', 'the fixed hashtags, at least one and each like «#word»')
  const closing = texts.get('closing')
  if (!filled(closing)) throw fail('closing', 'the closing of the caption, a non-empty string')
  const emoji = texts.get('emoji')
  if (typeof emoji !== 'boolean') throw fail('emoji', 'whether the captions have emoji, true or false')
  const voice = texts.get('voice')
  if (typeof voice !== 'string' || !isFile(join(folder, voice))) throw fail('voice', `the file of voice and tone, which exists in ${folder}`)
  const rules = strings('rules', 'the modules of the extra rules', false)
  return {
    hashtags,
    closing,
    emoji,
    avoid: strings('avoid', 'the phrases to avoid', false).map(lower),
    voice: join(folder, voice),
    rules,
  }
}

/** str.lower() */
function lower(text: string): string {
  return text.toLowerCase()
}

