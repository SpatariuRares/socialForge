/** Finds the sound that a microphone never gave (the computer slept, the page stalled), so that the time of the session stays true. */
import { SAMPLE_RATE } from '../types.ts'

/** More than this missing is a gap; less is the delay of a piece. */
const GAP_S = 1
/** After a stall the pieces that were only late come all together: how long to wait for them before calling it a gap. */
const LATE_S = 1

/**
 * Compares the samples with `clock`, in seconds. `hear` gets the pieces in order; `gap` comes before the first piece
 * after a gap, with the seconds to put in its place.
 */
export function gapFinder(clock: () => number, { hear, gap }: { hear(samples: Float32Array): void; gap(seconds: number): void }) {
  /** What the clock said at the first sample. */
  let start: number | null = null
  let received = 0
  /** The pieces since something went missing, from when, and the least that was missing since. */
  let held: Float32Array[] = []
  let since = 0
  let missing = 0

  function release(): void {
    const [pieces, seconds] = [held, missing]
    held = []
    missing = 0
    if (seconds > GAP_S) {
      received += seconds * SAMPLE_RATE
      gap(seconds)
    }
    for (const piece of pieces) hear(piece)
  }

  return {
    feed(samples: Float32Array): void {
      const now = clock()
      received += samples.length
      start ??= now - samples.length / SAMPLE_RATE
      const late = now - start - received / SAMPLE_RATE
      // No piece can come before it was recorded: the ones so far were the late ones.
      if (late < 0) start += late
      if (held.length === 0) {
        if (late <= GAP_S) return hear(samples)
        since = now
        missing = late
      }
      held.push(samples)
      missing = Math.min(missing, late)
      if (missing <= GAP_S || now - since >= LATE_S) release()
    },
    /** Gives what is still held: nothing more will come. */
    release,
  }
}
