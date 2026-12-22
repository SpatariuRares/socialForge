import { report as loudnessReport } from './loudness.ts'
import { report as motionReport } from './motion.ts'
import { FFMPEG, type MediaProbe } from './probe.ts'
import { MediaError } from './run.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

export const USAGE = `Usage: forge-media motion <reel.mp4>     # still stretches, beats and thresholds of a reel
       forge-media loudness <reel.mp4>   # the loudness of a reel (LUFS and peak), as it is`

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export async function main(argv: string[], io: Io, probe: MediaProbe = FFMPEG): Promise<number> {
  const [command, reel, ...rest] = argv
  if ([command, reel].some((arg) => arg === '--help' || arg === '-h')) {
    io.stdout(USAGE + '\n')
    return 0
  }
  if ((command !== 'motion' && command !== 'loudness') || reel === undefined || rest.length > 0) {
    io.stderr(USAGE + '\n')
    return 2
  }
  try {
    const text = command === 'motion' ? motionReport(await probe.motion(reel)) : loudnessReport(await probe.loudness(reel))
    io.stdout(text + '\n')
    return 0
  } catch (error) {
    if (error instanceof MediaError) {
      io.stderr(error.message + '\n')
      return 1
    }
    throw error
  }
}
