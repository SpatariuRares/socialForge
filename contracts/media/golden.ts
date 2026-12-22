// The golden cases of golden/, written by ReelForge (golden/generate.py) and read by the tests of
// packages/forge (test/media). Plain TypeScript, no imports outside this folder.

/** A number of a golden case: JSON has no infinities, the generator writes them as strings. */
export type GoldenNumber = number | '-inf' | 'inf'

/** One case of golden/motion.json: shares of pixels changed (or grey frames) and a duration in,
 * the measures, the problems and the report out. */
export interface MotionCase {
  case: string
  input: { changed: number[]; duration: number } | { gray_base64: string; duration: number }
  expected: {
    /** Only with gray_base64: the shares `changes` gives. */
    changes?: number[]
    motion: { duration: number; stills: Array<[number, number]>; beats: number[]; quiet: number; frozen: number }
    problems: string[]
    report: string
  }
}

/** One case of golden/loudness.json: an ffmpeg log (a file in golden/loudness/) or a measure in,
 * the measure, the gain, the problems with and without music and the report out; or, for a log
 * with no summary, the error. */
export interface LoudnessCase {
  case: string
  input: { log: string } | { measured: { integrated: number; peak: GoldenNumber } }
  expected:
    | { error: string }
    | {
        loudness: { integrated: GoldenNumber; peak: GoldenNumber }
        gain: number
        problems: { music: string[]; no_music: string[] }
        report: string
      }
}

/** golden/format.json: how Python writes and adds the numbers of the reports. */
export interface FormatCases {
  repr: Array<[GoldenNumber, string]>
  fixed1: Array<[GoldenNumber, string]>
  fixed3: Array<[GoldenNumber, string]>
  percent0: Array<[GoldenNumber, string]>
  general: Array<[GoldenNumber, string]>
  round1: Array<[number, number]>
  sum: Array<[number[], number]>
  loop_seconds: Array<[number, number]>
}
