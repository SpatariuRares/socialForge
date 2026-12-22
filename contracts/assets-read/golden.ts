// The golden cases of golden/cases.json, written by ReelForge (golden/generate.py) and read by the
// tests of packages/forge (test/assets). Plain TypeScript, no imports outside this folder.

/** A file of a case: its text, or its bytes in base64. */
export type FileContent = string | { base64: string }

/** What the reader did: returned `result` (JSON; a whole float of Python reads as a number), or
 * stopped with the one line `stop` (sys.exit), or raised the exception `raised` with `text`. */
export type Outcome = { result: unknown } | { stop: string } | { raised: string; text: string }

/** One case: a project (its files, `<ROOT>` its folder, `mtimes` in seconds after writing), one
 * reader called from the project folder on the post `faro` with `args`, and what it did. */
export interface ReaderCase {
  case: string
  files: Record<string, FileContent>
  mtimes: Record<string, number>
  fn: 'found' | 'word_starts' | 'read' | 'pose' | 'wardrobe'
  args: Record<string, unknown>
  expected: Outcome
}
