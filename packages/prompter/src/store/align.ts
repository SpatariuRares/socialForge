/** `prompter align`: gives the times of a session in seconds of the phone's clip, by matching the two recordings. */

import { existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { BLOOPERS_FILE, type Note, type Session, type Span } from '../../../../contracts/bloopers/bloopers.ts'
import { audioFileOf } from './data.ts'
import { decode } from './decode.ts'
import { StoreError } from './errors.ts'
import { readBloopers, updateBloopers } from './file.ts'
import { match, MATCH_RATE, profileOf } from './match.ts'

export interface AlignOptions {
  /** The id of the session to align; without it, the one that matches best. */
  session?: string
}

export interface Alignment {
  /** The id of the session aligned. */
  session: string
  /** The file name of the clip. */
  clip: string
  /** Seconds to add to a time of the session to have the time of the clip. */
  offset: number
  /** 0 to 1. */
  confidence: number
  /** Other sessions that are in the clip too: each is aligned by asking for it. */
  others: string[]
}

/** Finds the recording `clip` in the sessions of the post in folder `post` and fills the times of the clip. Writes nothing when no session clearly matches. */
export async function alignSession(post: string, clip: string, options: AlignOptions = {}): Promise<Alignment> {
  const file = resolve(clip)
  if (!existsSync(file)) throw new StoreError(`no clip at ${file}`)
  const bloopers = join(resolve(post), BLOOPERS_FILE)
  const ids = (readBloopers(post)?.sessions ?? []).map((session) => session.id).filter((id) => !options.session || id === options.session)
  if (!ids.length) throw new StoreError(`${bloopers} has no session ${options.session ?? 'to align'}`)
  const heard = ids.filter((id) => existsSync(audioFileOf(id)))
  if (!heard.length) throw new StoreError(`no audio on this computer for ${ids.map((id) => `session ${id} (${audioFileOf(id)})`).join(', ')}`)

  const name = basename(file)
  const sound = await decode(file, MATCH_RATE)
  const profile = profileOf(sound)
  const matches = []
  for (const id of heard) matches.push({ id, ...match(profileOf(await decode(audioFileOf(id), MATCH_RATE)), profile) })
  matches.sort((a, b) => Number(b.clear) - Number(a.clear) || b.confidence - a.confidence)
  const [best, ...rest] = matches as [(typeof matches)[number], ...typeof matches]
  if (!best.clear) {
    const which = rest.length ? `any of the ${matches.length} sessions` : `session ${best.id}`
    throw new StoreError(`${name} does not clearly match the audio of ${which} (confidence ${best.confidence.toFixed(2)}): nothing was written`)
  }

  updateBloopers(post, (saved) => {
    const session = saved.sessions.find((one) => one.id === best.id)
    if (!session) throw new StoreError(`${bloopers} has no session ${best.id}`)
    place(session, name, (span) => inClip(span, best.offset, sound.length / MATCH_RATE))
  })
  return { session: best.id, clip: name, offset: best.offset, confidence: best.confidence, others: rest.filter((one) => one.clear).map((one) => one.id) }
}

/** To the hundredth of a second, finer than a frame of video. */
const rounded = (seconds: number): number => Math.round(seconds * 100) / 100

/** The part of a span of the session that is in a clip of `duration` seconds; null when none is. */
function inClip([from, to]: Span, offset: number, duration: number): Span | null {
  const start = Math.max(0, from + offset)
  const end = Math.min(duration, to + offset)
  return start < end || (from === to && start === end) ? [rounded(start), rounded(end)] : null
}

/** Fills the seconds of the clip from those of the session, whatever an earlier align wrote. */
function place(session: Session, clip: string, toClip: (span: Span) => Span | null): void {
  session.clip = clip
  for (const moment of session.moments) {
    const about = moment.kind === 'note' ? aboutInSession(moment) : null
    moment.clip = toClip(moment.session)
    if (moment.kind !== 'note' || !about) continue
    if (moment.clip) Object.assign(moment, { about: toClip(about), about_session: about })
    else {
      moment.about = about
      delete moment.about_session
    }
  }
  for (const note of session.director?.notes ?? []) note.clip = toClip(note.session)
}

/** `about` in seconds of the session, whether or not the note has been aligned. */
function aboutInSession({ about, about_session, session, clip }: Note): Span | null {
  if (about_session) return about_session
  if (!about || !clip) return about
  // Aligned without `about_session` (by hand): back by as much as the note itself was moved. A start at 0 may have been cut there.
  const moved = clip[0] > 0 ? clip[0] - session[0] : clip[1] - session[1]
  return [rounded(Math.max(0, about[0] - moved)), rounded(Math.max(0, about[1] - moved))]
}
