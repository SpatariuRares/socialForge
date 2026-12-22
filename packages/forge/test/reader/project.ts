/**
 * The project of the reader test, as ReelForge's tests build it (ReaderProject of
 * tests/test_reader_test.py): two profiles, `dev` (five criteria from 0 to 2 in steps of 0.5, a
 * threshold strictly above 8) and `junior` (two criteria with its own threshold), the post `post`
 * among the drafts and a brief that picks dev alone. The brand pack is a plain one, with no
 * models or blocks of its own. The readers' answers are fake: no model is ever called.
 */

import { readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect } from 'vitest'
import { config } from '../../src/project/index.ts'
import { cli, materialize, type Done } from '../carousel/helpers.ts'

export const DEV = ['clear', 'useful', 'new', 'concrete', 'worth saving']
export const JUNIOR = ['clear', 'doable']
const NAMES = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
const WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

export const READER_TEST = `
[reader_test]
variants = 10
criteria = ["clear", "useful", "new", "concrete", "worth saving"]
scale = { min = 0, max = 2, step = 0.5 }
threshold = 8
profiles.dev = { file = "readers/dev.md" }
profiles.junior = { file = "readers/junior.md", criteria = ["clear", "doable"], scale = { min = 0, max = 2, step = 1 }, threshold = 2 }
`

export const CONFIG = `[folders]
content = "content"
renders = "out"
examples = "examples"
brand = "brand"

[states]
drafts = "drafts"
approved = "approved"
published = "published"

[page]
type = "educational"
language = "en"
formats = ["reel", "carousel", "image"]
`

export const BRAND = `[identity]
name = "Plain"

[style]
tokens = "brand/tokens.css"

[style.fonts.display]
family = "Plain Display"
file = "brand/display.woff2"
weight = "700"

[style.fonts.body]
family = "Plain Body"
file = "brand/body.woff2"
weight = "400"

[texts]
hashtags = ["#plain"]
closing = "See you."
emoji = true
voice = "voice.md"
`

/** The copy.json of an explainer, as write_explainer writes it. */
export function copyOf(slides = 3, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: 'explainer',
    name: 'Compound interest',
    hook: 'Saving every month? Here is what happens. 📈',
    emoji: '📈',
    reel_seconds: 60,
    caption: '  Saving every month? Here is what happens. 📈\n\nDetails inside.  ',
    slides: Array.from({ length: slides }, (_, n) => ({ tag: `Step ${WORDS[n]}`, title: `Point ${WORDS[n]}`, text: `Short detail ${WORDS[n]} for testing.` })),
    ...overrides,
  }
}

/** A grid whose sum is `total`, filled from the first criterion. */
export function scoresFor(total: number, criteria = DEV): Record<string, number> {
  const scores: Record<string, number> = {}
  let left = total
  for (const criterion of criteria) {
    const given = Math.min(2, left)
    scores[criterion] = given
    left -= given
  }
  return scores
}

/** A reader's answer as JSON. Python writes 2 and 1.5, JSON.stringify too: the same text. */
export function answer(total: number, criteria = DEV, overrides: Record<string, unknown> = {}): string {
  const scores = scoresFor(total, criteria)
  const text = (value: unknown): string => JSON.stringify(value)
  return text({ story: 'It says to save every month.', scores, doubt: 'Which bank?', doubt_slide: 2, ...overrides })
}

export class ReaderProject {
  readonly root: string

  constructor(extra: Record<string, string> = {}) {
    this.root = materialize({
      'reelforge.toml': CONFIG + READER_TEST,
      'brand/brand.toml': BRAND,
      'brand/voice.md': '# Voice\n',
      'brand/tokens.css': ':root {}\n',
      'brand/display.woff2': 'font',
      'brand/body.woff2': 'font',
      'readers/dev.md': 'A senior developer who reads on the train.',
      'readers/junior.md': 'A junior developer in the first job.',
      'content/drafts/post/copy.json': JSON.stringify(copyOf()),
      'content/approved/.keep': '',
      'content/published/.keep': '',
      'out/.keep': '',
      'examples/.keep': '',
      ...extra,
    })
    this.onlyDev()
  }

  cleanup(): void {
    rmSync(this.root, { recursive: true, force: true })
  }

  path(name: string): string {
    return join(this.root, name)
  }

  read(name: string): string {
    return readFileSync(this.path(name), 'utf8')
  }

  json(name: string): Record<string, any> {
    return JSON.parse(this.read(name))
  }

  write(name: string, text: string): void {
    mkdirSync(dirname(this.path(name)), { recursive: true })
    writeFileSync(this.path(name), text)
  }

  config(): config.Config {
    return config.load(this.root)
  }

  /** A brief that picks the dev profile alone (and `brief` on top). */
  onlyDev(brief: Record<string, unknown> = {}): void {
    const values = { profiles: ['dev'], ...brief }
    const lines = Object.entries(values).map(([key, value]) => `${key} = ${JSON.stringify(value)}`)
    this.write('out/post/brief.md', '+++\nid = "post"\n[reader_test]\n' + lines.join('\n') + '\n+++\n# Brief\n')
  }

  variant(number: number, hook: string | null = null, overrides: Record<string, unknown> = {}): string {
    const copy = JSON.parse(this.read('content/drafts/post/copy.json'))
    copy.hook = hook ?? `Variant ${NAMES[number - 1]} hook?`
    copy.slides[0].title = `Angle ${NAMES[number - 1]}`
    Object.assign(copy, overrides)
    const folder = `out/post/variants/${String(number).padStart(2, '0')}`
    this.write(`${folder}/copy.json`, JSON.stringify(copy))
    return folder
  }

  run(...argv: string[]): Promise<Done> {
    return cli(argv, this.root)
  }

  async checkJson(): Promise<Record<string, any>> {
    const done = await this.run('variants', 'check', 'post', '--json')
    expect(done.exit, done.stderr).toBe(0)
    return JSON.parse(done.stdout)
  }

  record(variant: string, profile: string, text: string, ...flags: string[]): Promise<Done> {
    this.write('answer.json', text)
    return this.run('variants', 'record', 'post', variant, profile, this.path('answer.json'), ...flags)
  }

  async readAll(totals: Record<number, number>, profile = 'dev'): Promise<void> {
    for (const [number, total] of Object.entries(totals)) {
      const done = await this.record(String(number).padStart(2, '0'), profile, answer(total, profile === 'junior' ? JUNIOR : DEV))
      expect(done.exit, done.stderr).toBe(0)
    }
  }
}
