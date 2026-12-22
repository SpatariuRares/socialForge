// The golden cases of golden/cases.json, written by ReelForge 0.16.0 (golden/generate.py) and
// read by the tests of packages/forge (test/render). Plain TypeScript, no imports outside this folder.
//
// Every step ran `reelforge <argv>` in a fresh process from the root of its case, with these
// fakes, which the tests copy:
// - HyperFrames (`npx --yes hyperframes@<pin> …`): `check --json` answers the step's FAKE_CHECK
//   (`{"layout": {"findings": []}}` without) with exit FAKE_CHECK_EXIT (0 without); `render
//   --output <target>` writes `MP4 <name of its folder>\n` in the target, from its folder;
//   `snapshot --at <t1,t2…> --no-end --output <dir>` writes frame-0001.png, frame-0002.png, … in
//   the folder, each `PNG <t>\n`;
// - `ffprobe … <file>`: the seconds after `seconds=` when the file starts with it, else 7.5;
// - `ffmpeg … -i <input> … <output>`: `FFMPEG <input name> <output name>\n` in the output; a .jpg
//   gets it as the comment of a JPEG of 1080×1350 pixels (FF D8, FF FE, FF C0, FF D9);
// - the media probe of the reel checks: no audio stream, motion that passes;
// - the engine part of the key of a cached slide (delivery.slide_fingerprint): `golden-base <name
//   of the post folder>`, and the key hashes its text with <ROOT> in place of the root.
// `calls` lists every command of a step, HyperFrames, ffprobe and ffmpeg, with its folder made
// absolute.
//
// Placeholders: <ROOT> is the root of the case (its real path). The outputs are the bytes ReelForge
// printed and wrote.

/** The content of a file: its text, or its bytes when they are not UTF-8. */
export type FileContent = string | { base64: string }

/** Files by path from <ROOT>. */
export type Files = Record<string, FileContent>

/** A command a step ran: its arguments and its folder. */
export interface Call {
  argv: string[]
  cwd: string
}

export interface Expected {
  stdout: string
  stderr: string
  exit: number
  written: Files
  removed: string[]
  calls: Call[]
}

/** One step: `reelforge <argv>`, with `env` (FAKE_CHECK, FAKE_CHECK_EXIT, REELFORGE_GSAP_PATH). */
export interface Step {
  argv: string[]
  env?: Record<string, string>
  expected: Expected
}

/** A project and its steps. `port`, what the port changes in it: `twins` names the folder of
 * the engine's test brand pack, where the TypeScript twins of its model and block go
 * (packages/forge/test/models/fixtures/engine/brand); a path with null is removed (their .py files). */
export interface CommandCase {
  case: string
  files: Files
  port?: Record<string, string | null>
  steps: Step[]
}

/** golden/cases.json */
export interface CasesFile {
  commands: CommandCase[]
}
