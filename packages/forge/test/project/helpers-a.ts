// Helpers of the ported unit tests (config, provider, provider-registry, init, language,
// preset-override, news-recap-page-type): temporary folders, the command line through main() with
// an io collector, the example brand pack of ReelForge (examples/brand) written to a folder, and
// what a TOML file holds as plain values.
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import { main } from '../../src/project/cli.ts'
import { loads } from '../../src/project/toml.ts'

const made: string[] = []

/** A new temporary folder, its real path; removed by cleanScratch. */
export function scratch(prefix = 'project-test-'): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  made.push(folder)
  return folder
}

/** Removes every folder scratch made. */
export function cleanScratch(): void {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true })
}

/** What a command printed and its exit code. */
export interface Done {
  stdout: string
  stderr: string
  exit: number
}

/** `forge-project <argv>` run in `cwd`, with a temporary folder of its own. */
export async function cli(argv: string[], cwd: string): Promise<Done> {
  let stdout = ''
  let stderr = ''
  const exit = await main(argv, { stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) }, { cwd, tmpdir: scratch('project-staging-') })
  return { stdout, stderr, exit }
}

/** Every file under `folder`, by its path relative to it with «/», with its bytes. */
export function files(folder: string, prefix = '', found = new Map<string, Buffer>()): Map<string, Buffer> {
  for (const entry of readdirSync(join(folder, prefix))) {
    const name = prefix ? `${prefix}/${entry}` : entry
    const path = join(folder, name)
    if (statSync(path).isDirectory()) files(folder, name, found)
    else found.set(name, readFileSync(path))
  }
  return found
}

/** `value` with Maps as objects and bigints as numbers, for toEqual. */
export function plain(value: unknown): unknown {
  if (typeof value === 'bigint') return Number(value)
  if (Array.isArray(value)) return value.map(plain)
  if (value instanceof Map) return Object.fromEntries([...value].map(([key, item]) => [String(key), plain(item)]))
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]))
  return value
}

/** The tables of the TOML file `file`, as plain values. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function readToml(file: string): any {
  return plain(loads(readFileSync(file, 'utf8')))
}

/** The brand.toml of ReelForge's example brand pack (examples/brand), its paths from `brand/`. */
export const EXAMPLE_BRAND_TOML = `# The example brand pack of the engine: the minimum to compose and render a post, without a
# presenter and without blocks or models of its own (the posts are explainers, the engine model).
# Paths are relative to the project root and start with \`brand/\`, the folder this pack expects:
# \`reelforge init --brand-from <this folder>\` copies it into the brand folder of a new project
# and moves the paths there. Fields: src/reelforge/brand.py and src/reelforge/brand_texts.py.

[identity]
name = "Plain Money"
mark = "brand/mark.svg"

[style]
tokens = "brand/tokens.css"
# Audio is optional and project-supplied; no effects or music are configured here.

# Space Grotesk and Inter, variable fonts under the SIL Open Font License (fonts/OFL-*.txt).
[style.fonts.display]
family = "Space Grotesk"
file = "brand/fonts/space-grotesk.woff2"
weight = "300 700"

[style.fonts.body]
family = "Inter"
file = "brand/fonts/inter.woff2"
weight = "100 900"

[texts]
hashtags = ["#plainmoney", "#personalfinance"]
closing = "Follow for one money idea a week."
emoji = true
avoid = ["financial freedom"]
voice = "voice.md"

# The project files the skills of the plugin read (\`reelforge info --json\`); voice is the one of
# [texts]. A real project adds lessons, swipe, hook_examples… as it writes them.
[knowledge]
niche = "brand/knowledge/niche.md"

# Without [preset], the page type keeps the Engine's Page Type Preset. A brand pack can override
# its model, formats, critiques, copy_rules and metric here (each one replaces the Engine value;
# the others stay), for example:
# [preset]
# critiques = ["copywriter", "substance", "director", "reel-critic"]
# metric = "shares"
`

const EXAMPLE_FILES: Record<string, string> = {
  'mark.svg':
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">\n' +
    '  <circle cx="16" cy="16" r="12" fill="var(--mark-fill)" stroke="var(--mark-outline)" stroke-width="2" />\n' +
    '  <path d="M11 17l4 4 7-9" fill="none" stroke="var(--mark-outline)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />\n' +
    '</svg>\n',
  'tokens.css': `/* The tokens of the example brand pack: the roles the engine blocks and formats read. */
:root {
  --color-bg: #f4f6f1;
  --color-bg-brand: #c9e7d2;
  --color-surface: #ffffff;
  --color-text: #14231b;
  --color-text-secondary: #4d5e54;
  --color-text-on-action: #ffffff;
  --color-action: #14231b;
  --color-accent: #2f9e5b;
  --color-accent-border: #1f7443;
  --lime-900: #14231b;
  --font-display: 'Space Grotesk', sans-serif;
  --font-body: 'Inter', sans-serif;
  --display-stretch: 100%;
  --display-weight: 700;
  --weight-bold: 700;
}
`,
  'voice.md': `# Voice and tone

Plain Money explains personal finance to people in their twenties who never had it explained.

- Short sentences, second person, no jargon without its meaning next to it.
- One idea per post, with one number from a source.
- Calm, never alarmist; no promises of getting rich.
`,
  'knowledge/niche.md': `# The niche

People aged 20 to 30 with a first salary: rent, savings, a first investment. They follow
personal finance pages for short, concrete explanations, not for market news.
`,
  // Stand-ins of the woff2 fonts: the readers only check that the files are there.
  'fonts/inter.woff2': 'wOF2 inter',
  'fonts/space-grotesk.woff2': 'wOF2 space-grotesk',
}

/** Writes the example brand pack into `dest`, its paths in brand.toml starting from `prefix`
 * (`brand`, as in examples/brand) instead of `brand`. */
export function writeExampleBrand(dest: string, prefix = 'brand'): void {
  for (const [name, content] of Object.entries(EXAMPLE_FILES)) {
    mkdirSync(join(dest, name, '..'), { recursive: true })
    writeFileSync(join(dest, name), content)
  }
  writeFileSync(join(dest, 'brand.toml'), EXAMPLE_BRAND_TOML.replaceAll('"brand/', `"${prefix}/`))
}

/** The interpreter of the example source of facts: init only writes it, never runs it. */
export const PYTHON = '/usr/bin/python3'

/** A temporary project folder for each test, like Project of ReelForge's test_init.py, with the
 * examples of the repo (the brand pack and the paths of the example source of facts) in a folder
 * of their own. */
export class Project {
  root = ''
  examples = ''

  /** Registers the folders of each test: call it once at the top of a describe. */
  static each(): Project {
    const project = new Project()
    beforeEach(() => {
      project.root = scratch('project-root-')
      project.examples = scratch('project-examples-')
      mkdirSync(join(project.examples, 'brand'))
      writeExampleBrand(join(project.examples, 'brand'))
    })
    afterEach(cleanScratch)
    return project
  }

  reelforge(argv: string[], cwd?: string): Promise<Done> {
    return cli(argv, cwd ?? this.root)
  }

  /** The answers file, outside the project, which must stay empty when an answer is wrong. */
  writeAnswers(answers: unknown): string {
    const file = join(scratch('project-answers-'), 'answers.json')
    writeFileSync(file, JSON.stringify(answers))
    return file
  }

  /** The source of facts of the examples, as a command line. */
  factsSource(): string {
    return `${PYTHON} ${join(this.examples, 'facts/from_file.py')} ${join(this.examples, 'facts/facts.json')}`
  }

  /** init with the example brand pack and the example source of facts. */
  initExample(...extra: string[]): Promise<Done> {
    return this.reelforge([
      'init',
      '--language',
      'en',
      '--brand-from',
      join(this.examples, 'brand'),
      '--post-type',
      'explainer',
      '--facts-command',
      `explainer=${this.factsSource()}`,
      ...extra,
    ])
  }
}
