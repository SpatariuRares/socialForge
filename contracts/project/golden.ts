// The golden cases of golden/, written by ReelForge 0.16.0 (golden/generate.py) and read by the
// tests of packages/forge (test/project). Plain TypeScript, no imports outside this folder.
//
// Paths are stabilized: <ROOT> is the root of the case (a temporary folder, its real path),
// <STAGING> the temporary folder `init` stages the new project in.

/** The content of a file of a case: its text, or its bytes when they are not UTF-8. */
export type FileContent = string | { base64: string }

/** The project of a case: files by path from <ROOT>, and the empty folders it needs. */
export interface Project {
  files: Record<string, FileContent>
  dirs?: string[]
}

/** One case of golden/info.json, provider.json or init.json: a command line run from `cwd` (a
 * folder of <ROOT>, "" for the root) on the project, and what it printed, its exit code and the
 * files it wrote (changed or new). */
export interface CommandCase extends Project {
  case: string
  cwd: string
  /** The command line after the program name, as `reelforge` took it. */
  argv: string[]
  expected: {
    stdout: string
    stderr: string
    exit: number
    written: Record<string, FileContent>
  }
}

/** One case of golden/project.json: what the readers read from the project, or the line of the
 * first error. The values keep Python's int and float apart (7 and 7.0): read the file with a
 * reader that does, not JSON.parse. */
export interface ProjectCase extends Project {
  case: string
  expected: { error: string } | { config: Record<string, unknown>; brand: Record<string, unknown>; texts: Record<string, unknown> }
}
