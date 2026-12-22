// The golden cases of golden/cases.json, written by ReelForge 0.16.0 (golden/generate.py) and
// read by the tests of packages/forge (test/compose). Plain TypeScript, no imports outside this folder.
//
// Every case ran in a fresh process from a bootstrap with these fakes, which the tests copy:
// - the Renderer: `prepare(cf, content, out, formats)` composes the post and, for each of its
//   formats (carousel, reel, image, in that order), writes <out>/<cf>/<format>/index.html
//   (`<!-- <cf> <format> -->`, `<h1><name></h1>`, then `<p><family> <file name></p>` per font of
//   the brand pack it was given), copies each font into <out>/<cf>/<format>/assets/ and prints the
//   folder (unless asked to be quiet: the reference);
// - the still of a Three.js model: <project>/.hyperframes/preview/frame-0001.png, the bytes
//   `PNG <model> <controls as JSON with sorted keys>`, returned;
// - the staging of the tokens, fonts, effects and 3D models does nothing.
//
// Placeholders: <ROOT> is the root of the case (its real path). The outputs are kept as the bytes
// ReelForge printed and wrote, and `result` of the plans as Python's json.dumps of the Scene Plans,
// so 7 and 7.0 stay apart: compare them as text.

/** The content of a file: its text, or its bytes when they are not UTF-8. */
export type FileContent = string | { base64: string }

/** Files by path from <ROOT>. */
export type Files = Record<string, FileContent>

/** What the oracle did: returned `result`, stopped with `stop` (sys.exit) or raised `raised` with
 * `text`; and what it printed on stderr and wrote or removed. */
export interface LibraryExpected {
  result?: unknown
  stop?: string
  raised?: string
  text?: string
  stderr: string
  written: Files
  removed: string[]
}

/** A call of the library: `plans.of(cf, …, formats)` (with a music finder giving
 * `/music/<seconds>.mp3` when `music`), the cover of the carousel staged in `project`, the files
 * of the Three.js models, the staged files of `folder`, or reference.differences(). */
export interface LibraryCall {
  fn: 'plans' | 'cover' | 'files' | 'staged_files' | 'differences'
  cf?: string
  formats?: string[]
  music?: boolean
  project?: string
  folder?: string
}

/** One case of the library: the oracle's project, and `port`, the files the port changes in it
 * (the same `cover.art` in TypeScript). */
export interface LibraryCase {
  case: string
  files: Files
  port?: Record<string, string>
  call: LibraryCall
  expected: LibraryExpected
}

export interface Expected {
  stdout: string
  stderr: string
  exit: number
  written: Files
  removed: string[]
}

/** `reelforge <argv>` steps in the folder `cwd` of the case (the root without). */
export interface CommandCase {
  case: string
  files: Files
  port?: Record<string, string>
  cwd?: string
  steps: Array<{ argv: string[]; expected: Expected }>
}

/** golden/cases.json */
export interface CasesFile {
  plans: LibraryCase[]
  cover: LibraryCase[]
  three: LibraryCase[]
  differences: LibraryCase[]
  commands: CommandCase[]
}
