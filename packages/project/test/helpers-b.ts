// Shared fixtures of the ported unit tests (ReelForge's tests/examples.py and the setUp of
// HandoffProjectTest in tests/test_handoff.py): temporary folders, the fake brand pack and an
// isolated temporary project with a test brand pack like tests/fixture/brand/.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A new temporary folder, its real path (macOS: /private/var/…). */
export function temporary(prefix: string): string {
  return realpathSync(mkdtempSync(join(tmpdir(), `${prefix}-`)))
}

/** Removes the folders made with `temporary`. */
export function remove(...folders: string[]): void {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
}

/** Writes `text` in `file`, making its folders. */
export function write(file: string, text: string | Buffer): void {
  mkdirSync(join(file, '..'), { recursive: true })
  writeFileSync(file, text)
}

export function read(file: string): string {
  return readFileSync(file, 'utf8')
}

/** Appends `text` to `file`. */
export function append(file: string, text: string): void {
  writeFileSync(file, read(file) + text)
}

// A fake brand pack: another name, other tokens and fonts, no presenter.
export const FAKE_TOML = `[identity]
name = "Lanterna"
mark = "marca/segno.svg"

[style]
tokens = "marca/colori.css"
sfx = "marca/suoni"

[style.fonts.display]
family = "Lanterna Grotesk"
file = "marca/font/lanterna-grotesk.woff2"
weight = "300 800"

[style.fonts.body]
family = "Lanterna Text"
file = "marca/font/lanterna-text.woff2"
weight = "400"
`
export const FAKE_MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
  <circle fill="var(--mark-fill)" cx="5" cy="5" r="4" />
</svg>
`
export const FAKE_TOKENS = `:root {
  --color-accent: #2a6fdb;
  --color-bg: #fefefe;
  --font-display: 'Lanterna Grotesk', serif;
}
`

/** A fake brand pack in `root/marca`, with its files; returns the folder. */
export function writeFakeBrand(root: string): string {
  const folder = join(root, 'marca')
  mkdirSync(join(folder, 'font'), { recursive: true })
  mkdirSync(join(folder, 'suoni'))
  writeFileSync(join(folder, 'brand.toml'), FAKE_TOML)
  writeFileSync(join(folder, 'segno.svg'), FAKE_MARK)
  writeFileSync(join(folder, 'colori.css'), FAKE_TOKENS)
  writeFileSync(join(folder, 'font/lanterna-grotesk.woff2'), 'grotesk')
  writeFileSync(join(folder, 'font/lanterna-text.woff2'), 'text')
  writeFileSync(join(folder, 'suoni/pop.mp3'), 'pop')
  return folder
}

/** The test brand pack of the engine (tests/fixture/brand/brand.toml), with its paths under
 * `brand/` of the project, as HandoffProjectTest copies it. */
export const FIXTURE_BRAND = `[identity]
name = "Forgia"
mark = "brand/marchio.svg"

[style]
tokens = "brand/tokens.css"

[style.fonts.display]
family = "Forgia Display"
file = "brand/fonts/display.woff2"
weight = "400 900"
stretch = "75% 125%"

[style.fonts.body]
family = "Forgia Body"
file = "brand/fonts/body.woff2"
weight = "400 800"

[presenter]
folder = "brand/presenter"
base_outfit = "base"
poses = ["presenta", "ciao", "spiega", "indica", "pensa", "festeggia"]
expressions = [["sorpresa", "sorride", "perplessa", "decisa", "ride", "boh"]]

[presenter.roles]
greet = "ciao"
celebrate = "festeggia"
explain = "spiega"
point = "indica"
think = "pensa"
present = "presenta"

[blocks]
folder = "brand/blocks"

[models]
folder = "brand/models"
default = "scheda"
closing = "closing"
examples = "brand/esempi"

[texts]
hashtags = ["#forgia", "#reel"]
closing = "Un post di prova del motore: seguici!"
emoji = true
avoid = ["frase da non dire"]
voice = "voce.md"
`

/** The reelforge.toml of HandoffProjectTest.write_config. */
export function handoffConfig(
  language = 'en',
  pageType = 'educational',
  formats: string[] | null = ['reel', 'carousel', 'image'],
): string {
  return [
    '[folders]',
    'content = "content"',
    'renders = "out"',
    'examples = "examples"',
    'brand = "brand"',
    'reference = "reference"',
    '',
    '[states]',
    'drafts = "drafts"',
    'approved = "approved"',
    'published = "published"',
    '',
    '[page]',
    `type = "${pageType}"`,
    `language = "${language}"`,
    ...(formats !== null ? [`formats = ${JSON.stringify(formats).replaceAll(',', ', ')}`] : []),
    '',
  ].join('\n')
}

/** An isolated temporary project as HandoffProjectTest makes it: the test brand pack in brand/,
 * the state folders, out/ and examples/, and reelforge.toml. Returns the root. */
export function handoffProject(prefix: string): string {
  const root = temporary(prefix)
  const brand = join(root, 'brand')
  write(join(brand, 'brand.toml'), FIXTURE_BRAND)
  write(join(brand, 'voce.md'), 'Del tu, corto.\n')
  for (const state of ['drafts', 'approved', 'published']) mkdirSync(join(root, 'content', state), { recursive: true })
  mkdirSync(join(root, 'out'))
  mkdirSync(join(root, 'examples'))
  writeConfig(root)
  return root
}

export function writeConfig(root: string, ...args: Parameters<typeof handoffConfig>): void {
  writeFileSync(join(root, 'reelforge.toml'), handoffConfig(...args))
}
