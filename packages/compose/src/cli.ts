/**
 * The command line, `forge-compose sync|reference|three`: ReelForge's `reelforge` commands of the
 * same names (cli.py), run in the project found from the current folder, with the engine options
 * --example, --content=<dir> and --out=<dir>. The projects and the stills are the render's: they
 * go through the Renderer of `Place` (none: the command stops when it needs one).
 */

import { copyFileSync, mkdirSync } from 'node:fs'
import { AssetsReadError } from '@social-forge/assets-read'
import { allModels, ModelsError, openScope, PyException, type Scope } from '@social-forge/models'
import { ConfigError, pyjson, pypath, three as threes } from '@social-forge/project'
import { ready } from '@social-forge/reader-test'
import { ComposeError } from './errors.ts'
import { examplesOf, write as writeReference } from './reference.ts'
import { NO_RENDERER, requiredFormats, type Renderer } from './renderer.ts'
import { checkText, controls as controlsOf } from './three.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs and the Renderer it plugs in. */
export interface Place {
  cwd: string
  renderer?: Renderer
}

export const USAGE = `Usage: forge-compose sync
         # each model's example prepared in the formats of the page by the Renderer, in
         # <renders>/preview/<model>/
       forge-compose reference
         # rewrite folders.reference with the example projects of the Renderer, stand-in fonts and
         # no music; text files whole, the others in binari.txt (riferimento: the old name)
       forge-compose three check
         # the Three.js models of the brand pack ([three] of brand.toml, the catalog): each model
         # with its revision and its controls
       forge-compose three preview <model> [control=value…]
         # a still of one model (the catalog's defaults for the controls not given, face.pupil=80
         # for a nested one), checked against the catalog, by the Renderer, as
         # <renders>/three/<model>.png
Engine options: --example (the trial posts of examples/), --content=<dir>, --out=<dir>.`

const HELP = ['--help', '-h']
const EXAMPLE = ['--example', '--esempio']
const FOLDERS = ['--content=', '--out=']
const ALIASES: Readonly<Record<string, string>> = { riferimento: 'reference' }
const COMMANDS = ['sync', 'reference', 'three']
const THREE_USAGE = 'three check, three preview <model> [control=value…]'

class Exit extends Error {
  readonly code: number
  readonly text: string

  constructor(code: number, text: string) {
    super(text)
    this.code = code
    this.text = text
  }
}

/** The one line and exit code of a stop, as ReelForge prints it; null for an error that is not
 * one. */
function oneLine(error: unknown): [string, number] | null {
  if (error instanceof ComposeError) return [error.message, error.code]
  if (error instanceof ConfigError || error instanceof ModelsError || error instanceof AssetsReadError) return [error.message, 1]
  if (error instanceof Error && error.name === 'BrandError') return [error.message, 1]
  if (error instanceof PyException) return [`${error.type}: ${error.message}`, 1]
  if (error instanceof pyjson.JSONDecodeError) return [`json.decoder.JSONDecodeError: ${error.message}`, 1]
  return null
}

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd() }): Promise<number> {
  try {
    const printed = await run(argv, io, place)
    if (printed !== null) io.stdout(printed + '\n')
    return 0
  } catch (error) {
    if (error instanceof Exit) {
      io.stderr(error.text + '\n')
      return error.code
    }
    const found = oneLine(error)
    if (found === null) throw error
    io.stderr(found[0] + '\n')
    return found[1]
  }
}

async function run(argv: string[], io: Io, place: Place): Promise<string | null> {
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    const command = ALIASES[argv[0]!] ?? argv[0]!
    if (HELP.includes(command) || COMMANDS.includes(command)) return USAGE
    throw new Exit(2, USAGE)
  }
  const scope = await openScope(place.cwd, { cwd: place.cwd, warn: (line) => io.stderr(line + '\n') })
  ready(scope)
  const example = argv.some((arg) => EXAMPLE.includes(arg))
  let out = example ? scope.config.examples : scope.config.renders
  const chosen = argv.filter((arg) => FOLDERS.some((prefix) => arg.startsWith(prefix)))
  for (const arg of chosen) if (arg.startsWith('--out=')) out = pypath.normal(arg.slice('--out='.length))
  const args = argv.filter((arg) => !EXAMPLE.includes(arg) && !chosen.includes(arg))
  if (args.length) args[0] = ALIASES[args[0]!] ?? args[0]!
  const renderer = place.renderer ?? NO_RENDERER
  const [name, ...rest] = args
  if (name === 'sync' && !rest.length) {
    await sync(scope, renderer)
    return null
  }
  if (name === 'reference' && !rest.length) return writeReference(scope, renderer)
  if (name === 'three') return three(rest, out, scope, renderer)
  throw new Exit(2, USAGE)
}

/** `sync`: each model's example prepared in <renders>/preview/<model>/ (render.preview). */
export async function sync(scope: Scope, renderer: Renderer): Promise<void> {
  const preview = pypath.join(scope.config.renders, 'preview')
  for (const model of allModels(scope)) {
    const examples = examplesOf(model, scope)
    await renderer.prepare(model.name, examples, preview, requiredFormats(model.name, examples, scope))
  }
}

/** `three check|preview`: the Three.js models of the brand pack. */
async function three(args: string[], out: string, scope: Scope, renderer: Renderer): Promise<string> {
  const models = scope.brand.three
  if (models === null) throw new ComposeError('brand.toml has no [three] table: the brand pack has no Three.js models')
  if (args.length === 1 && args[0] === 'check') return checkText(models)
  if (args.length >= 2 && args[0] === 'preview') {
    const [, name, ...pairs] = args
    const model = models.models.get(name!)
    if (model === undefined) throw new ComposeError(`unknown model «${name}», the catalog has ${[...models.models.keys()].join(', ')}`)
    const controls = controlsOf(pairs)
    const problems = threes.controlProblems(model, controls, 'controls')
    if (problems.length) throw new ComposeError(problems.join('\n'))
    const folder = pypath.join(out, 'three')
    if (!renderer.threePreview) throw new ComposeError(`${name}: the render cannot draw a still of a model: give a Renderer with threePreview`)
    const png = await renderer.threePreview(pypath.join(folder, name!), name!, controls)
    const target = pypath.join(folder, `${name}.png`)
    mkdirSync(folder, { recursive: true })
    copyFileSync(png, target)
    return target
  }
  throw new ComposeError(THREE_USAGE, 2)
}
