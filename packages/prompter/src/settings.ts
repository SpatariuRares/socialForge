/** What the prompter remembers between two starts: its settings, and the author's own known words. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentName } from './director/agents.ts'
import { dataFolder, StoreError } from './store/index.ts'

export const AGENT_NAMES = ['claude', 'codex', 'agy'] as const satisfies AgentName[]

export interface Settings {
  /** Absolute path of the content folder; null when none was ever given. */
  content: string | null
  /** Null: the director is off. */
  agent: AgentName | null
}

export const settingsFile = (): string => join(dataFolder(), 'settings.json')
export const knownWordsFile = (): string => join(dataFolder(), 'known-words.txt')

/** Anything missing or unreadable counts as never given: the command line gives it again. */
export function readSettings(): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> | null = null
  try {
    saved = JSON.parse(readFileSync(settingsFile(), 'utf8'))
  } catch {
    // The first start, or a file broken by hand.
  }
  return {
    content: typeof saved?.content === 'string' ? saved.content : null,
    agent: AGENT_NAMES.find((name) => name === saved?.agent) ?? null,
  }
}

export function saveSettings(settings: Settings): void {
  write(settingsFile(), `${JSON.stringify(settings, null, 2)}\n`)
}

const EXPLANATION = `# Known words of the prompter: names and foreign terms that never turn the box red.
# One per line, more than one word is fine (for example: last 30 days). Lines that start with # are not read.
# They are added to the built-in list. A change counts from the next take: no need to start again.
`

/** Creates the file, with only its explanation, when there is none. */
export function createKnownWords(): void {
  if (!existsSync(knownWordsFile())) write(knownWordsFile(), EXPLANATION)
}

/** The author's words; none when there is no file. */
export function readKnownWords(): string[] {
  if (!existsSync(knownWordsFile())) return []
  return readFileSync(knownWordsFile(), 'utf8')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
}

function write(path: string, text: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    writeFileSync(path, text)
  } catch (error) {
    throw new StoreError(`${path} cannot be written (${(error as Error).message})`)
  }
}
