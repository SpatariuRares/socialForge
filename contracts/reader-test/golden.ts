// The golden cases of golden/cases.json, written by ReelForge 0.16.0 (golden/generate.py) and
// read by the tests of packages/forge (test/reader, test/carousel). Plain TypeScript, no imports outside this folder.
//
// Paths are stabilized: <ROOT> is the root of the case (a temporary folder, its real path). The
// outputs are kept as the bytes ReelForge printed and wrote, so 7 and 7.0 stay apart: compare
// them as text, never through JSON.parse.

/** The content of a file: its text, or its bytes when they are not UTF-8 (finalists.zip). */
export type FileContent = string | { base64: string }

/** Files by path from <ROOT>. */
export type Files = Record<string, FileContent>

/** What a command step printed, its exit code and the files it wrote (new or changed) and
 * removed. */
export interface CommandExpected {
  stdout: string
  stderr: string
  exit: number
  written: Files
  removed: string[]
}

/** What a call step returned, as the bootstrap of generate.py printed it: `{"value": …}` or
 * `{"error": {"type", "message"}}`, json.dumps(…, ensure_ascii=False, indent=2) and a newline.
 * `type` is ReaderTestError for guard and PublicationError for summary (ReaderTestError here). */
export interface CallExpected {
  outcome: string
  written: Files
  removed: string[]
}

interface StepBase {
  /** Files written before the step (a null-free text each). */
  write?: Record<string, string>
  /** Files removed before the step. */
  remove?: string[]
}

/** `reelforge <argv>` in the folder of the case, the time frozen at golden `now`. */
export interface CommandStep extends StepBase {
  argv: string[]
  /** Standard input, for `record … -`. */
  stdin?: string
  expected: CommandExpected
}

/** reader_test.guard(cf, <ROOT>/content, <ROOT>/out) or publication.reader_summary(cf,
 * <ROOT>/out): the block of check and render, the reader_test block of publication.json. */
export interface CallStep extends StepBase {
  call: 'guard' | 'summary'
  cf: string
  expected: CallExpected
}

export type Step = CommandStep | CallStep

/** A project (`files`) and the steps run on it in order, from `cwd` (the root without). With
 * `usage`, every step is a wrong command line: ReelForge prints its message and exits 1, the port
 * prints its usage and exits 2. */
export interface Case {
  case: string
  files: Record<string, string>
  cwd?: string
  usage?: boolean
  steps: Step[]
}

/** golden/cases.json */
export interface CasesFile {
  /** The frozen time, datetime.now(UTC).isoformat(timespec="seconds") in every case. */
  now: string
  groups: Record<'check' | 'record' | 'rank' | 'pick' | 'unpick' | 'usage' | 'folders' | 'library', Case[]>
}
