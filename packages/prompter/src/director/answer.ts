/** Reads the answer of an agent: the fixed form of the request, and nothing else. */

import type { DirectorNote } from '../../../../contracts/bloopers/bloopers.ts'

export const KINDS = ['keep', 'redo', 'decide', 'blooper'] as const satisfies DirectorNote['kind'][]
export const MOST_NOTES = 8
/** Longer than the request allows: past this it is not a line for a screen. */
const LONGEST_TEXT = 240

/** A note as the agent writes it: tied to phrases, numbered from 1. */
export interface AgentNote {
  kind: DirectorNote['kind']
  phrases: number[]
  text: string
}

export type Answer =
  | { notes: AgentNote[] }
  /** The agent says it failed, or wrote something else: its words. */
  | { failed: string }
  /** It is JSON, in another form. */
  | { malformed: true }

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** What the CLI prints around the answer: Claude Code one object with `result`, Agy one object with
 * `response`, or an event with it among others, one for each line. */
function wrapper(text: string): Json | undefined {
  const whole = parse(text)
  const found = whole === undefined ? text.split('\n').map(parse).findLast((line) => isObject(line) && line.event === 'result') : whole
  if (!isObject(found)) return undefined
  const inner = found.event === 'result' && isObject(found.result) ? found.result : found
  return ['result', 'response', 'error', 'is_error', 'status'].some((key) => key in inner) ? inner : undefined
}

export function readAnswer(printed: string): Answer {
  let text = printed.trim()
  const around = wrapper(text)
  if (around) {
    const said = [around.result, around.response].find((value) => typeof value === 'string') as string | undefined
    const failed = around.is_error === true || Boolean(around.error) || (typeof around.status === 'string' && around.status !== 'SUCCESS')
    if (failed) return { failed: typeof around.error === 'string' ? around.error : (said ?? '') }
    if (said === undefined) return { malformed: true }
    text = said.trim()
  }
  const fences = [...text.matchAll(/^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*$/gm)]
  const value = parse(fences.length === 1 ? fences[0]![1]! : text)
  if (value === undefined) return text.includes('{') ? { malformed: true } : { failed: text }
  if (!isObject(value) || !onlyKeys(value, ['notes']) || !Array.isArray(value.notes) || !value.notes.every(isNote)) return { malformed: true }
  return { notes: value.notes.map((note) => ({ ...note, text: note.text.trim().replace(/\s+/g, ' ') })) }
}

const onlyKeys = (value: Json, keys: string[]): boolean => Object.keys(value).every((key) => keys.includes(key))

function isNote(value: unknown): value is AgentNote {
  return (
    isObject(value) &&
    onlyKeys(value, ['kind', 'phrases', 'text']) &&
    KINDS.some((kind) => kind === value.kind) &&
    Array.isArray(value.phrases) &&
    value.phrases.length > 0 &&
    value.phrases.every(Number.isInteger) &&
    typeof value.text === 'string' &&
    value.text.trim() !== '' &&
    value.text.length <= LONGEST_TEXT
  )
}
