/** What the prompter remembers between two starts: its settings, and the author's own known words. */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { AgentName } from './director/agents.ts'
import { Problem, reason } from './problem.ts'
import { dataFolder } from './store/index.ts'
import { DEFAULT_SETTINGS, type TakeSettings } from './take/index.ts'

export const AGENT_NAMES = ['claude', 'codex', 'agy'] as const satisfies AgentName[]

/** A known agent, or the author's own command with its arguments. Null: the director is off. */
export type AgentSetting = AgentName | [program: string, ...args: string[]] | null

interface Settings {
  /** Absolute path of the content folder; null when none was ever given. */
  content: string | null
  agent: AgentSetting
  pace: Pick<TakeSettings, 'calmUpTo' | 'briskUpTo'>
}

const settingsFile = (): string => join(dataFolder(), 'settings.json')
export const knownWordsFile = (): string => join(dataFolder(), 'known-words.txt')

/** The file as it is; empty at the first start. The author writes in it too, so a mistake is told and never overwritten. */
function saved(): Record<string, unknown> {
  if (!existsSync(settingsFile())) return {}
  let value: unknown
  try {
    value = JSON.parse(readFileSync(settingsFile(), 'utf8'))
  } catch (error) {
    throw new Problem(`${settingsFile()} cannot be read (${reason(error)}): correct it or delete it`)
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Problem(`${settingsFile()} is not a JSON object: correct it or delete it`)
  return value as Record<string, unknown>
}

function agentIn(value: unknown): AgentSetting {
  if (value === undefined || value === null) return null
  const known = AGENT_NAMES.find((name) => name === value)
  if (known) return known
  if (Array.isArray(value) && value[0] && value.every((part) => typeof part === 'string')) return value as [string, ...string[]]
  throw new Problem(`${settingsFile()}: "agent" is ${AGENT_NAMES.join(', ')}, null, or a command as a list ["/path/to/command", "argument"], not ${JSON.stringify(value)}`)
}

function paceIn({ calmUpTo = DEFAULT_SETTINGS.calmUpTo, briskUpTo = DEFAULT_SETTINGS.briskUpTo }: Record<string, unknown>): Settings['pace'] {
  if (typeof calmUpTo === 'number' && typeof briskUpTo === 'number' && calmUpTo > 0 && calmUpTo < briskUpTo) return { calmUpTo, briskUpTo }
  throw new Problem(
    `${settingsFile()}: "calmUpTo" and "briskUpTo" are words per second, above 0 and the first below the second, not ${JSON.stringify(calmUpTo)} and ${JSON.stringify(briskUpTo)}`,
  )
}

/** Throws a Problem, in one line, on a value the author wrote wrong. */
export function readSettings(): Settings {
  const all = saved()
  return { content: typeof all.content === 'string' ? all.content : null, agent: agentIn(all.agent), pace: paceIn(all) }
}

/** Changes what the command line gives, and leaves the rest of the file as the author wrote it. */
export function saveSettings(changes: Pick<Settings, 'content' | 'agent'>): void {
  write(settingsFile(), `${JSON.stringify({ ...saved(), ...changes }, null, 2)}\n`)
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
    throw new Problem(`${path} cannot be written (${reason(error)})`)
  }
}
