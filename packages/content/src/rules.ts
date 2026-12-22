/**
 * The extra rules of the brand pack, `[texts] rules` of brand.toml (ReelForge's brand_texts.py
 * imports them as Python modules). Their format in this repository is not decided, so they are
 * read as strings and loaded only when one names a TypeScript or JavaScript module of the project
 * (a path from the project root ending in .ts, .js or .mjs), with the loader of packages/models;
 * any other name is a Python module and stops: `[texts] rules <name> is Python: convert it to
 * .ts`. A module exports `captionProblems(caption, facts)` (the problems of the caption, which
 * `check` adds to the engine's) or `hashtags(facts, tags)` (the render's), or both.
 */

import { loadModule, type CaptionRules, type PyDict } from '@social-forge/models'
import { pypath, type Config, type Texts } from '@social-forge/project'
import { ContentError } from './errors.ts'

const MODULE = /\.(ts|js|mjs)$/
export const HOOKS = ['hashtags', 'captionProblems'] as const

type Hashtags = (facts: PyDict, tags: string[]) => string[]

/** The rules of the brand pack, loaded. */
export interface TextRules {
  /** The caption problems of every module that has them; null without such a module. */
  captionRules: CaptionRules | null
  /** The hashtags of a post, the fixed ones passed through every module that has the hook. */
  hashtags: (facts: PyDict, tags: readonly string[]) => string[]
}

/** The `[texts] rules` of `texts`, loaded from the project of `config`. */
export async function textRules(config: Config, texts: Texts): Promise<TextRules> {
  const problems: CaptionRules[] = []
  const tags: Hashtags[] = []
  for (const name of texts.rules) {
    if (!MODULE.test(name)) throw new ContentError(`[texts] rules ${name} is Python: convert it to .ts`)
    const module = await loadModule(pypath.join(config.root, name))
    if (typeof module.captionProblems !== 'function' && typeof module.hashtags !== 'function') {
      throw new ContentError(`[texts] rules «${name}», a module with neither ${HOOKS.join(' nor ')}`)
    }
    if (typeof module.captionProblems === 'function') problems.push(module.captionProblems as CaptionRules)
    if (typeof module.hashtags === 'function') tags.push(module.hashtags as Hashtags)
  }
  return {
    captionRules: problems.length ? (caption, facts) => problems.flatMap((rule) => rule(caption, facts)) : null,
    hashtags: (facts, fixed) => tags.reduce((found, rule) => rule(facts, found), [...fixed]),
  }
}
