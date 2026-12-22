// The golden cases of golden/cases.json, written by ReelForge 0.16.0 (golden/generate.py) and
// read by the tests of packages/forge (test/cli). Plain TypeScript, no imports outside this folder.
//
// `commands` is what cli.py v0.16.0 knows, read from the module and its source: the command map
// of packages/forge/src/cli is tested against it. `cases` are `reelforge <argv>` steps run on small
// projects with no fake, each in a fresh process with PATH the system folders and ffmpeg's, HOME
// `<ROOT>/home` and SHELL /bin/sh (no Provider CLI is found). <ROOT> is the root of the case.

/** The content of a file: its text, or its bytes when they are not UTF-8 (the MP4). */
export type FileContent = string | { base64: string }

/** One `case` of cli.run: its pattern as source, the command word, the guard. */
export interface Dispatch {
  pattern: string
  command: string | null
  guard: string | null
}

export interface Commands {
  /** cli.USAGE, the module docstring. */
  usage: string
  commands: string[]
  aliases: Record<string, string>
  help: string[]
  example: string[]
  folders: string[]
  provider_option: string
  drawing: string[]
  image_kinds: string[]
  render_parts: string[]
  provider_usage: string
  variants_usage: string
  three_usage: string
  /** The commands cli.main runs before cli.run. */
  before_run: string[]
  dispatch: Dispatch[]
}

export interface Expected {
  stdout: string
  stderr: string
  exit: number
  written: Record<string, FileContent>
  removed: string[]
}

export interface Step {
  argv: string[]
  /** From this folder of the case (the root without). */
  cwd?: string
  /** Standard input, with <ROOT>. */
  stdin?: string
  expected: Expected
}

export interface Case {
  case: string
  files: Record<string, FileContent>
  steps: Step[]
}

/** golden/cases.json */
export interface CasesFile {
  version: string
  commands: Commands
  cases: Case[]
}
