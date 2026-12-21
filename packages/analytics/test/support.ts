import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach } from 'vitest'
import { rmSync } from 'node:fs'
import { main } from '../src/cli.ts'

export const COLUMNS = [
  'post', 'kind', 'model', 'published', 'weekday', 'hour', 'reading', 'hook', 'outfit', 'slides',
  'views', 'reach', 'saved', 'shares', 'interactions', 'saved_pct', 'shares_pct', 'avg_watch_s',
  'skip_pct', 'follows', 'profile_visits', 'reader_score', 'reader_below',
]

const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** A fresh page folder outside the repository, with `content/` and `renders/` inside. */
export function page(): { root: string; content: string; renders: string } {
  const root = mkdtempSync(join(tmpdir(), 'forge-analytics-'))
  made.push(root)
  return { root, content: join(root, 'content'), renders: join(root, 'renders') }
}

/** Writes `data` as JSON (or as is, when a string) at `path`, making its folders. */
export function write(path: string, data: unknown): string {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  return path
}

/** A Handoff as ReelForge writes it in `<renders>/<post>/handoff.json`. */
export function handoff(post: string, creative: { model: string; hook: string; outfit: string | null; slides: string[] }) {
  return {
    handoff_version: 1,
    post,
    name: post,
    model: creative.model,
    language: 'en',
    caption: `${creative.hook}\n\n#page`,
    caption_file: null,
    reel: null,
    carousel: null,
    image: null,
    creative: { hook: creative.hook, outfit: creative.outfit, slides: creative.slides },
  }
}

/** Runs the command line as a person would, and returns what it printed and its exit code. */
export function run(...argv: string[]): { out: string; err: string; code: number } {
  let out = ''
  let err = ''
  const code = main(argv, { stdout: (text) => (out += text), stderr: (text) => (err += text) })
  return { out, err, code }
}
