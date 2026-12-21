/**
 * The creative choices of a post, from its Handoff (`<renders>/<post>/handoff.json`,
 * ReelForge's public contract to external apps, `handoff_version: 1`).
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ReportError } from './errors.ts'
import { isObject } from './insights.ts'

export const HANDOFF_VERSION = 1

export interface Creative {
  model: string
  hook: string
  outfit: string | null
  slides: string[]
}

/** The Handoff file of `post` under `renders`, or undefined when there is none. */
export function handoffFile(renders: string | undefined, post: string): string | undefined {
  if (!renders) return undefined
  const file = join(renders, post, 'handoff.json')
  return existsSync(file) ? file : undefined
}

/** Reads the creative choices of the Handoff `file`; stops with a one-line `ReportError` naming it. */
export function readCreative(file: string): Creative {
  let data: unknown
  try {
    data = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    throw new ReportError(`${file}: not a readable JSON Handoff (${(error as Error).message.replace(/\s+/g, ' ').trim()})`)
  }
  if (!isObject(data)) throw new ReportError(`${file}: expected a JSON object`)
  if (data.handoff_version !== HANDOFF_VERSION) {
    throw new ReportError(`${file}: handoff_version ${JSON.stringify(data.handoff_version)} is not one this report reads (${HANDOFF_VERSION})`)
  }
  const creative = data.creative
  if (typeof data.model !== 'string' || !isObject(creative)) throw new ReportError(`${file}: needs a string model and a creative object`)
  const { hook, outfit, slides } = creative
  if (typeof hook !== 'string' || (outfit !== null && typeof outfit !== 'string') || !Array.isArray(slides) || !slides.every((slide) => typeof slide === 'string')) {
    throw new ReportError(`${file}: creative needs a string hook, a string or null outfit and a list of slide names`)
  }
  return { model: data.model, hook, outfit, slides }
}

// Emoji and their modifiers, as ReelForge strips them from a hook.
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]+/gu

/** The creative fields of a post with no Handoff: only the hook saved in its entry, without emoji, and no choices. */
export function creativeWithoutHandoff(hook: string | undefined): Creative {
  return { model: '', hook: (hook ?? '').replace(EMOJI, '').split(/\s+/).filter(Boolean).join(' '), outfit: '', slides: [] }
}
