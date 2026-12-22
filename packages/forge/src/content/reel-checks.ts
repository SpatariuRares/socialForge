/**
 * The checks on a rendered reel (ReelForge's reel_checks.py): its audio level, then its motion,
 * read through a media probe (packages/media) and the facts of its Scene Plan; the render stops
 * on the problems they return. The render calls them; they are here so that it finds them ready.
 *
 * A silent reel (no music in the brand pack and no Voiceover) keeps the level of its project
 * effects: only its peak is checked. Without an audio stream only the motion check applies. When
 * the level fails, the motion is not measured.
 */

import { loudness, motion, type MediaProbe } from '../media/index.ts'

/** The facts of the reel its checks need: the source of its music track (null without one),
 * whether it has its Voiceover and the level of its model, in LUFS (Model.loudness; the social
 * level when absent). */
export interface ReelFacts {
  music: string | null
  voiced: boolean
  target?: number
}

/** The part of a reel Scene Plan the facts come from (compose.py's ReelPlan, the render's). */
export interface PlannedReel {
  music: { src: string } | null
  voiceover: unknown
  loudness?: number
}

/** The facts of the reel from its Scene Plan alone: its music source, whether it has a Voiceover
 * and the level of its model. */
export function facts(plan: PlannedReel): ReelFacts {
  return { music: plan.music ? plan.music.src : null, voiced: plan.voiceover !== null && plan.voiceover !== undefined, target: plan.loudness ?? loudness.TARGET }
}

/** A music track with no sound (the stand-in of a brand pack without music), or no track. */
export async function silent(track: string | null, probe: MediaProbe): Promise<boolean> {
  return track === null || (await probe.loudness(track)).peak === -Infinity
}

/** What fails, given the `audio` facts of the reel: a heading naming the check, then one line per
 * problem; empty if it passes. */
export async function problems(reel: string, audio: ReelFacts, probe: MediaProbe): Promise<string[]> {
  let level: string[]
  if (!(await probe.hasAudio(reel))) level = []
  else if (!audio.voiced && (await silent(audio.music, probe))) level = loudness.problems(await probe.loudness(reel), false)
  else {
    const target = audio.target ?? loudness.TARGET
    level = loudness.problems(await probe.normalize(reel, target), true, target)
  }
  if (level.length) return ['audio off level (reelforge/loudness.py)', ...level]
  const slow = motion.problems(await probe.motion(reel))
  if (slow.length) return ['too slow (reelforge/motion.py)', ...slow]
  return []
}
