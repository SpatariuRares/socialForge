/** `bloopers.json`, beside the post: what happened while its takes were recorded. */

export const BLOOPERS_FILE = 'bloopers.json'
export const SCHEMA_VERSION = 1

/** From and to, in seconds. */
export type Span = [number, number]

/** Seconds of one of the phone's clips. */
export interface Place {
  /** The file name of the clip, one of the `clips` of the session. */
  file: string
  span: Span
}

/** When something was said. */
export interface Placed {
  /** In seconds of the recording session on the computer. */
  session: Span
  /** Null until `prompter align` has found it in a clip. */
  clip: Place | null
}

/** Words that were probably swallowed: a suspicion, never a verdict. */
export interface Stumble extends Placed {
  id: number
  kind: 'stumble'
  /** The best guess of the intended words. */
  said: string
  /** What the literal model wrote. */
  heard: string
  words: string[]
  /** The id of the repetition that came out well. */
  repeated_by?: number
}

/** A phrase said again. */
export interface Repetition extends Placed {
  id: number
  kind: 'repetition'
  said: string
}

/** What the author said about the take, aloud. It wins over everything else in the file. */
export interface Note extends Placed {
  id: number
  kind: 'note'
  said: string
  verdict: 'keep' | 'drop' | null
  /** The phrase the note is about; null when none came before it. */
  about: Placed | null
}

export type Moment = Stumble | Repetition | Note

export interface DirectorNote {
  kind: 'keep' | 'redo' | 'decide' | 'blooper'
  /** Where, one or more: a note may compare phrases far apart. */
  places: Placed[]
  text: string
}

export interface Director {
  agent: string
  /** ISO 8601 with an offset. */
  at: string
  /** The most important first. */
  notes: DirectorNote[]
}

export interface Session {
  /** When it started: ISO 8601 with an offset. */
  id: string
  /** The file names of the phone's clips aligned so far, in order of time: the phone may make a file at each pause. */
  clips: string[]
  moments: Moment[]
  /** Null when the director is off. */
  director: Director | null
}

export interface Bloopers {
  schema_version: typeof SCHEMA_VERSION
  sessions: Session[]
}

export type BloopersRead = { ok: true; file: Bloopers } | { ok: false; reason: string }

const ISO_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isMoment = (value: unknown): value is string => typeof value === 'string' && ISO_WITH_OFFSET.test(value) && !Number.isNaN(Date.parse(value))
const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1
const isSpan = (value: unknown): value is Span =>
  Array.isArray(value) && value.length === 2 && value.every((second) => Number.isFinite(second) && second >= 0) && value[0] <= value[1]

const SPAN = 'is not two seconds, from and to'

function placedProblem({ session, clip }: Record<string, unknown>): string | undefined {
  if (!isSpan(session)) return `\`session\` ${SPAN}`
  if (clip === null) return undefined
  if (!isObject(clip) || typeof clip.file !== 'string') return '`clip` is not a place in a file, or null'
  return isSpan(clip.span) ? undefined : `\`clip.span\` ${SPAN}`
}

function momentProblem(entry: unknown): string | undefined {
  if (!isObject(entry)) return 'not an object'
  if (!isId(entry.id)) return '`id` is not a positive integer'
  if (!['stumble', 'repetition', 'note'].includes(entry.kind as string)) return '`kind` is not stumble, repetition or note'
  const placed = placedProblem(entry)
  if (placed) return placed
  if (typeof entry.said !== 'string') return '`said` is not text'
  if (entry.kind === 'stumble') {
    if (typeof entry.heard !== 'string') return '`heard` is not text'
    if (!Array.isArray(entry.words) || !entry.words.every((word) => typeof word === 'string')) return '`words` is not a list of words'
    if (entry.repeated_by !== undefined && !isId(entry.repeated_by)) return '`repeated_by` is not the id of a moment'
  }
  if (entry.kind === 'note') {
    if (entry.verdict !== null && entry.verdict !== 'keep' && entry.verdict !== 'drop') return '`verdict` is not keep, drop or null'
    if (entry.about === null) return undefined
    const about = isObject(entry.about) ? placedProblem(entry.about) : 'not a place or null'
    if (about) return `\`about\`: ${about}`
  }
  return undefined
}

function directorNoteProblem(entry: unknown): string | undefined {
  if (!isObject(entry)) return 'not an object'
  if (!['keep', 'redo', 'decide', 'blooper'].includes(entry.kind as string)) return '`kind` is not keep, redo, decide or blooper'
  if (typeof entry.text !== 'string') return '`text` is not text'
  if (!Array.isArray(entry.places) || entry.places.length === 0) return '`places` is not a list with at least one place'
  for (const place of entry.places) {
    const problem = isObject(place) ? placedProblem(place) : 'not an object'
    if (problem) return `\`places\`: ${problem}`
  }
  return undefined
}

function sessionProblem(entry: unknown): string | undefined {
  if (!isObject(entry)) return ': not an object'
  if (!isMoment(entry.id)) return ': `id` is not an ISO 8601 moment with its offset'
  if (!Array.isArray(entry.clips) || !entry.clips.every((clip) => typeof clip === 'string')) return ': `clips` is not a list of file names'
  if (!Array.isArray(entry.moments)) return ': `moments` is not a list'
  const ids = new Set<number>()
  for (const [index, moment] of entry.moments.entries()) {
    const problem = momentProblem(moment) ?? (ids.has(moment.id) ? '`id` is already taken' : undefined)
    if (problem) return `, moment ${index + 1}: ${problem}`
    ids.add(moment.id)
  }
  if (entry.director === null) return undefined
  if (!isObject(entry.director)) return ': `director` is not an object or null'
  if (typeof entry.director.agent !== 'string') return ', director: `agent` is not text'
  if (!isMoment(entry.director.at)) return ', director: `at` is not an ISO 8601 moment with its offset'
  if (!Array.isArray(entry.director.notes)) return ', director: `notes` is not a list'
  for (const [index, note] of entry.director.notes.entries()) {
    const problem = directorNoteProblem(note)
    if (problem) return `, director note ${index + 1}: ${problem}`
  }
  return undefined
}

/** The file in `value`, parsed from its JSON and left as it is (fields this version does not know included), or why it cannot be read, in one line. */
export function parseBloopers(value: unknown): BloopersRead {
  if (!isObject(value)) return { ok: false, reason: 'not an object' }
  if (value.schema_version !== SCHEMA_VERSION) return { ok: false, reason: `unknown schema_version ${JSON.stringify(value.schema_version)}` }
  if (!Array.isArray(value.sessions)) return { ok: false, reason: '`sessions` is not a list' }
  const ids = new Set<string>()
  for (const [index, session] of value.sessions.entries()) {
    const problem = sessionProblem(session) ?? (ids.has(session.id) ? ': `id` is already taken' : undefined)
    if (problem) return { ok: false, reason: `session ${index + 1}${problem}` }
    ids.add(session.id)
  }
  return { ok: true, file: value as unknown as Bloopers }
}
