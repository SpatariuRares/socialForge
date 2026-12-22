// The golden cases of golden/, written by ReelForge (golden/generate.py) and read by the tests of
// packages/forge (test/reel/presenter). Plain TypeScript, no imports outside this folder.

/** A file of a case: its text, or a binary file (an image) kept once in golden/files/. */
export type FileContent = string | { file: string }

/** One case of golden/commands.json: a project (its files, and empty folders), the folder the
 * command runs in and its argv; stdout, stderr, the exit code, every file written or changed and
 * the files removed. `<ROOT>` stands for the project folder. */
export interface CommandCase {
  case: string
  files: Record<string, FileContent>
  dirs?: string[]
  cwd: string
  argv: string[]
  expected: {
    stdout: string
    stderr: string
    exit: number
    written: Record<string, FileContent>
    removed?: string[]
  }
}

/** An array as numpy keeps it: its shape, dtype and bytes (little-endian, C order). */
export interface RawArray {
  shape: number[]
  dtype: 'uint8' | 'float32'
  data: string
}

/** One case of Pillow's resize: an image of mode `mode`, the filter and the size, the result. */
export interface ResampleCase {
  mode: 'L' | 'RGB' | 'RGBA' | 'F'
  filter: 'bilinear' | 'bicubic' | 'lanczos'
  size: [number, number]
  input: RawArray
  output: RawArray
}

/** A sheet of the cases and how Pillow decodes it, as an RGB PNG. */
export interface DecodeCase {
  name: string
  file: { file: string }
  rgb: { file: string }
}

/** blinks.track(seed, seconds, starts). */
export interface BlinkCase {
  seed: string
  seconds: number
  starts: number[]
  track: { duration: number; times: number[] }
}

/** A patch as presenter.patch returns it. */
export interface GoldenPatch {
  src: string
  x: number
  y: number
  w: number
  h: number
}

/** presenter.talking and blinks.eyelids on the fit file of a talking pose spiega of the outfit
 * base, its pose a 260×420 PNG, the presenter folder `<ROOT>/presenter`. */
export interface TalkingCase {
  case: string
  fit: FileContent
  expected: {
    talking: { error: string } | null | { pose: string; width: number; height: number; mouths: Array<[string, GoldenPatch]> }
    eyelids: { error: string } | null | GoldenPatch
  }
}

/** golden/library.json */
export interface LibraryCases {
  resample: ResampleCase[]
  decode: DecodeCase[]
  blinks: BlinkCase[]
  talking: TalkingCase[]
}
