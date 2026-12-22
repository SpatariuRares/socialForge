// The golden cases of golden/cases.json, written by ReelForge 0.16.0 (golden/generate.py) and
// read by the tests of packages/forge (test/content). Plain TypeScript, no imports outside this folder.
//
// Every step ran `reelforge <argv>` in a fresh process started from a bootstrap with these fakes,
// which the tests copy:
// - the Renderer: `prepare` writes <out>/<post>/carousel/index.html,
//   `<div id="root" data-width="1080" data-height="1350"></div>\n`, when the formats have the
//   carousel; `render` writes, for each part not listed in <out>/<post>/.fake-skip (one per
//   line), post-1.jpg … post-N.jpg (N the carousel slides of the model; a baseline JPEG header of
//   1080×1350, or of the `WxH` in .fake-size, then `<post> slide <n>`), reel.mp4 (`fake reel
//   <post>`), image.jpg (the 1080×1350 header, then `image`) and caption.txt (the caption of the
//   composed post, stripped, and a newline), then handoff.json (handoff.write);
// - git: `tracked(repo, path)` is false for the paths listed in <content>/.git/untracked;
//   `commit_and_push(repo, paths, message)` appends `<message>: <paths joined by a space>\n` to
//   <content>/.git/commits.log and returns the stripped text of <content>/.git/fail, if any;
// - the zip: every member stamped 2026-01-01 00:00:00, external attributes 0o100644 << 16.
// The hook-check runs `python -m reelforge check` in a child process without the bootstrap.
//
// Placeholders: <ROOT> is the root of the case (its real path), in the outputs, the files and
// stdin. In delivery.json, `source` is "<SOURCE>" and each media hash "<MEDIA>" (they hash
// absolute paths and the engine's own files); `digests` pins the hash itself. The outputs are
// kept as the bytes ReelForge printed and wrote, so 7 and 7.0 stay apart: compare them as text,
// never through JSON.parse.

/** The content of a file: its text, or its bytes when they are not UTF-8 (JPEG, zip). */
export type FileContent = string | { base64: string }

/** Files by path from <ROOT>. */
export type Files = Record<string, FileContent>

/** What a step printed, its exit code and the files it wrote (new or changed) and removed. */
export interface Expected {
  stdout: string
  stderr: string
  exit: number
  written: Files
  removed: string[]
}

/** `reelforge <argv>` in the folder of the case. */
export interface Step {
  argv: string[]
  /** Standard input (the hook payload), with <ROOT>. */
  stdin?: string
  /** Files written before the step (a null-free text each). */
  write?: Record<string, string>
  /** Files removed before the step. */
  remove?: string[]
  expected: Expected
}

/** A project (`files`) and the steps run on it in order, from `cwd` (the root without). With
 * `usage`, every step is a wrong command line: ReelForge prints its command list and exits 1, the
 * port prints its usage and exits 2. */
export interface Case {
  case: string
  files: Record<string, string>
  cwd?: string
  usage?: boolean
  steps: Step[]
}

/** delivery._digest(files, extra) on files given by relative path strings (from the folder of
 * the vector): sha256(extra), then for each file its path string, a NUL byte and the sha256 of
 * its bytes; the hex digest. */
export interface Digest {
  extra: string
  files: Array<{ path: string; base64: string }>
  digest: string
}

/** golden/cases.json */
export interface CasesFile {
  /** Kept for the shape of the other contracts: no step of this slice reads the clock. */
  now: string
  digests: Digest[]
  groups: Record<'check' | 'checks' | 'facts' | 'hook' | 'handoff' | 'deliver' | 'states' | 'usage' | 'folders', Case[]>
}
