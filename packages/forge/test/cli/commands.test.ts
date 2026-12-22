/**
 * The command map against ReelForge 0.16.0's cli.py, as generate.py read it: every command of
 * USAGE, every alias and every `case` of cli.run (and the commands cli.main runs before it) maps
 * to a package or to NOT_PORTED with a reason; nothing is left over; the texts are cli.py's.
 */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { CasesFile } from '../../../../contracts/reelforge/golden.ts'
import { matched } from '../../src/cli/cli.ts'
import { ALIASES, COMMANDS, NOT_PORTED, OTHER_ALIASES } from '../../src/cli/commands.ts'
import { PROVIDER_USAGE, THREE_USAGE, USAGE, VARIANTS_USAGE } from '../../src/cli/usage.ts'
import { VERSION } from '../../src/cli/version.ts'
import { caseEnv, cleanup, cli, materialize } from './helpers.ts'

const cases = JSON.parse(readFileSync(new URL('../../../../contracts/reelforge/golden/cases.json', import.meta.url), 'utf8')) as CasesFile
const golden = cases.commands
const mapped = (command: string): boolean => Object.hasOwn(COMMANDS, command) || Object.hasOwn(NOT_PORTED, command)

describe('the texts', () => {
  it("are cli.py's", () => {
    expect(USAGE).toBe(golden.usage)
    expect(PROVIDER_USAGE).toBe(golden.provider_usage)
    expect(VARIANTS_USAGE).toBe(golden.variants_usage)
    expect(THREE_USAGE).toBe(golden.three_usage)
  })
})

describe('the command map', () => {
  it('maps every command of USAGE, and no other', () => {
    const unmapped = golden.commands.filter((command) => !mapped(command))
    expect(unmapped, 'commands of cli.py with no package and no reason').toEqual([])
    const extra = [...Object.keys(COMMANDS), ...Object.keys(NOT_PORTED)].filter((command) => !golden.commands.includes(command))
    expect(extra, 'commands cli.py does not have').toEqual([])
  })

  it('maps every case of cli.run and the commands main runs before it', () => {
    for (const found of golden.dispatch) {
      if (found.command === null) {
        expect(found.pattern).toBe('_')
        continue
      }
      expect(mapped(found.command), found.pattern).toBe(true)
    }
    for (const command of golden.before_run) expect(mapped(command), command).toBe(true)
  })

  it('keeps every alias', () => {
    expect(ALIASES).toEqual(golden.aliases)
    for (const [alias, command] of Object.entries(ALIASES)) expect(mapped(command), alias).toBe(true)
    for (const kind of golden.image_kinds) expect(matched(['image', kind, 'name', 'prompt.txt']), kind).toBe('image')
    for (const part of golden.render_parts) expect(matched(['render', 'post', part]), part).toBe('render')
    const italian = golden.image_kinds.filter((kind) => !['sheets', 'memes', 'illustrations'].includes(kind))
    for (const kind of italian) expect(Object.keys(OTHER_ALIASES), kind).toContain(`image ${kind}`)
    for (const part of ['carosello', 'immagine', 'didascalia']) expect(Object.keys(OTHER_ALIASES)).toContain(`render <name> ${part}`)
    expect(golden.example).toContain('--esempio')
    expect(Object.keys(OTHER_ALIASES)).toContain('--esempio')
  })

  it('gives a reason for each command not ported', () => {
    for (const [command, reason] of Object.entries(NOT_PORTED)) expect(reason.length, command).toBeGreaterThan(20)
  })

  it('names a bin of the package that runs each command', () => {
    for (const [command, { target, via, bin }] of Object.entries(COMMANDS)) {
      const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { bin: Record<string, string> }
      expect(Object.keys(manifest.bin), command).toContain(bin.split(' ')[0])
    }
  })
})

describe('info', () => {
  it('reports the version of this package as the engine', async () => {
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }
    expect(VERSION).toBe(manifest.version)
    const root = materialize(cases.cases.find((found) => found.case === 'info')!.files)
    const done = await cli(['info', '--json'], root, caseEnv(root))
    cleanup()
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout).toContain(`"engine": "${VERSION}"`)
  })
})
