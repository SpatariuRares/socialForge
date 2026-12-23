/** `prompter align`: gives the times of a session in seconds of the phone's clip, by matching the two recordings. */

import { existsSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { BLOOPERS_FILE, type Place, type Placed, type Session, type Span } from '../../../../contracts/bloopers/bloopers.ts'
import { hundredths } from '../time.ts'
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
    addClip(session, name, best.offset, sound.length / MATCH_RATE)
  })
  return { session: best.id, clip: name, offset: best.offset, confidence: best.confidence, others: rest.filter((one) => one.clear).map((one) => one.id) }
}

/** Parts of two clips this close, in seconds, may touch: a match is a little less exact. */
const TOUCH = 0.2

/** Everything of a session that has a place in the clips. */
const placesOf = ({ moments, director }: Session): Placed[] => [
  ...moments,
  ...moments.flatMap((moment) => (moment.kind === 'note' && moment.about ? [moment.about] : [])),
  ...(director?.notes ?? []).flatMap((note) => note.places),
]

/** The part of it that is in its clip, in seconds of the session. */
function partInClip({ session: [from, to] }: Placed, { span: [start, end] }: Place): Span {
  return start === 0 ? [Math.max(from, to - end), to] : [from, Math.min(to, from + end - start)]
}

/**
 * Gives the places of the clip `file`, whatever an earlier align of it wrote, and leaves those of the other clips.
 * What the phone cut in two belongs to the clip with the longer part. Two clips of the same sound are a mistake.
 */
function addClip(session: Session, file: string, offset: number, duration: number): void {
  const others = session.clips.filter((clip) => clip !== file)
  const all = placesOf(session)
  // A clip the author took off the list by hand goes with its places.
  for (const placed of all) if (placed.clip && !others.includes(placed.clip.file)) placed.clip = null

  if (others.length === session.clips.length) {
    const startOf = (clip: string): number => {
      const placed = all.find((one) => one.clip?.file === clip)
      return placed ? partInClip(placed, placed.clip!)[0] - placed.clip!.span[0] : -Infinity
    }
    const next = others.findIndex((clip) => startOf(clip) > -offset)
    session.clips.splice(next < 0 ? others.length : next, 0, file)
  }

  for (const placed of all) {
    const [from, to] = placed.session
    const [start, end] = [Math.max(from, -offset), Math.min(to, duration - offset)]
    if (start > end || (start === end && from !== to)) continue
    const clip = { file, span: [hundredths(start + offset), hundredths(end + offset)] as Span }
    if (!placed.clip) {
      placed.clip = clip
      continue
    }
    const [theirStart, theirEnd] = partInClip(placed, placed.clip)
    if (Math.min(end, theirEnd) - Math.max(start, theirStart) > TOUCH) {
      throw new StoreError(
        `${file} and ${placed.clip.file} both hold seconds ${from} to ${to} of session ${session.id}: nothing was written. `
        + `To use ${file} instead, take ${placed.clip.file} off the \`clips\` of the session and align again`,
      )
    }
    if (end - start > theirEnd - theirStart) placed.clip = clip
  }
}
