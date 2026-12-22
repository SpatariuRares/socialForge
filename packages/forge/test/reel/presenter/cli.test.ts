// The command line: the help, a wrong command line, the engine options, the stops before a
// command runs.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main, USAGE } from '../../../src/reel/presenter/cli.ts'
import { TOOLS } from '../../../src/reel/presenter/outfit.ts'
import { temporary } from './helpers.ts'

const tmp = temporary()
const CONFIG = `[folders]
content = "content"
renders = "out"
examples = "examples"
brand = "brand"

[states]
drafts = "drafts"
approved = "approved"
published = "published"

[page]
type = "educational"
language = "en"
`
const BRAND = `[identity]
name = "Base"

[style]
tokens = "brand/tokens.css"

[style.fonts.display]
family = "Base Display"
file = "brand/display.woff2"
weight = "700"

[style.fonts.body]
family = "Base Body"
file = "brand/body.woff2"
weight = "400"
`

async function run(argv: string[], cwd = tmp.path): Promise<[number, string, string]> {
  let stdout = ''
  let stderr = ''
  const code = await main(argv, { stdout: (text) => (stdout += text), stderr: (text) => (stderr += text) }, { cwd, tools: TOOLS })
  return [code, stdout, stderr]
}

describe('the command line', () => {
  it('the help is the usage, with or without a project', async () => {
    for (const argv of [['--help'], ['-h'], ['mouths', '--help'], ['espressioni', '-h']]) expect(await run(argv)).toEqual([0, USAGE + '\n', ''])
  })

  it('the help of an unknown command is a wrong command line', async () => {
    expect(await run(['vola', '--help'])).toEqual([2, '', USAGE + '\n'])
  })

  it('without reelforge.toml every command stops with one line', async () => {
    const [code, stdout, stderr] = await run(['mouths', 'a.png', 'base', 'spiega'])
    expect([code, stdout]).toEqual([1, ''])
    expect(stderr).toMatch(/^reelforge\.toml is missing: [^\n]*\n$/)
  })

  it('a wrong command line prints the usage and exits 2', async () => {
    writeFileSync(join(tmp.path, 'reelforge.toml'), CONFIG)
    mkdirSync(join(tmp.path, 'brand'))
    writeFileSync(join(tmp.path, 'brand/brand.toml'), BRAND)
    for (const argv of [[], ['mouths', 'a.png', 'base'], ['expressions', 'e.png', 'base', '5'], ['import-mascot', 'm', 'base', '--forse'], ['vola']]) {
      const [code, stdout, stderr] = await run(argv)
      expect([code, stdout, stderr], argv.join(' ')).toEqual([2, '', USAGE + '\n'])
    }
  })
})
