/**
 * The command line of the render, `forge-render` (ReelForge's cli.py for the commands that go
 * through the render): `fill`, `render` and `render <piece>` here; `deliver` through
 * packages/content and `sync`, `reference` and `three` through packages/compose, each with this
 * Renderer; `browser ensure`, which installs the browser of HyperFrames. A stop is one line on
 * stderr and exit 1 (2 for a usage error, 3 for checks after the render that could not run).
 */

import { AssetsReadError } from '../assets/index.ts'
import { ComposeError, main as composeMain, type Renderer as ComposeRenderer } from '../compose/index.ts'
import { CAPTION, ContentError, main as contentMain, PARTS, postFormats } from '../content/index.ts'
import { MediaError } from '../media/index.ts'
import { ModelsError, openScope, PyException, type Scope } from '../models/index.ts'
import { ConfigError, pyjson, pypath } from '../project/index.ts'
import { ReaderTestError } from '../reader/errors.ts'
import { ready } from '../reader/reader-test.ts'
import { RenderError } from './errors.ts'
import { browserHome, ensureBrowser, type Installer } from './hyperframes.ts'
import { HyperFrames, type RenderPlace } from './renderer.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs and what the tests fix: everything a RenderPlace takes, and the
 * installer of `browser ensure`. */
export interface Place extends Omit<RenderPlace, 'stdout' | 'stderr' | 'scope'> {
  installer?: Installer
}

export const USAGE = `Usage: forge-render fill <name>
         # projects in <renders>/<name>/ for page.formats (reel, carousel, image) or, if copy.json
         # has it, the \`formats\` of the post
       forge-render render <name>
         # fill, check and render the formats of the post (reel.mp4, post-N.jpg or post-N.mp4 for
         # an animated slide, image.jpg); always caption.txt and handoff.json; the reel audio at
         # social level, a stop if the reel is slow; then the [checks] after_render commands
       forge-render render <name> reel|carousel|image|caption
         # only that piece, even when not configured; handoff.json refreshed
       forge-render deliver <name> [--force] [--json]
         # forge-content deliver, rendering through this package
       forge-render sync | reference | three check | three preview <model> [<control>=<value>…]
         # forge-compose's commands, rendering through this package
       forge-render browser ensure
         # download chrome-headless-shell for HyperFrames into the app data folder (it shows its
         # progress); the renders use it, or HYPERFRAMES_BROWSER_PATH when set
Options: --example (examples/ for content and renders), --content=<folder>, --out=<folder>`

const HELP = ['--help', '-h']
const EXAMPLE = ['--example', '--esempio']
const FOLDERS = ['--content=', '--out=']
const CONTENT = ['deliver']
const COMPOSE = ['sync', 'reference', 'riferimento', 'three']

class Exit extends Error {
  readonly code: number
  readonly text: string
  constructor(
    code: number,
    text: string,
  ) {
    super(text)
    this.code = code
    this.text = text
  }
}

const usage = (): Exit => new Exit(2, USAGE)

function oneLine(error: unknown): [string, number] | null {
  if (error instanceof RenderError || error instanceof ContentError || error instanceof ComposeError) return [error.message, error.code]
  if (error instanceof ReaderTestError || error instanceof ConfigError || error instanceof ModelsError || error instanceof AssetsReadError || error instanceof MediaError) return [error.message, 1]
  if (error instanceof Error && error.name === 'BrandError') return [error.message, 1]
  if (error instanceof PyException) return [`${error.type}: ${error.message}`, 1]
  if (error instanceof pyjson.JSONDecodeError) return [`json.decoder.JSONDecodeError: ${error.message}`, 1]
  return null
}

/** The Renderer with its stops as the errors of the command line that calls it (ContentError or
 * ComposeError), so that they come out as one line there. */
function speaking(renderer: HyperFrames, as: (message: string, code: number) => Error): ComposeRenderer {
  const wrapped = <T>(work: () => Promise<T>): Promise<T> =>
    work().catch((error: unknown) => {
      if (error instanceof RenderError || error instanceof MediaError || error instanceof ReaderTestError) throw as(error.message, error instanceof RenderError ? error.code : 1)
      throw error
    })
  return {
    carouselTemplate: renderer.carouselTemplate,
    places: renderer.places,
    prepare: (cf, content, out, formats, options) => wrapped(() => renderer.prepare(cf, content, out, formats, options)),
    render: (cf, content, out, parts) => wrapped(() => renderer.render(cf, content, out, parts)),
    threePreview: (project, model, controls) => wrapped(() => renderer.threePreview(project, model, controls)),
  }
}

export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd() }): Promise<number> {
  try {
    const printed = await run(argv, io, place)
    if (printed !== null) io.stdout(printed + '\n')
    return 0
  } catch (error) {
    if (error instanceof Delegated) return error.code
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
  if (!argv.length || HELP.includes(argv[0]!)) {
    if (argv.length) return USAGE
    throw usage()
  }
  const [name] = argv
  // A scope opened quietly: the command line that delegates already said its warnings.
  const quiet = (): Promise<Scope> => openScope(place.cwd, { cwd: place.cwd, warn: () => {} })
  if (CONTENT.includes(name!)) {
    // As ReelForge's deliver: what the render prints goes to stderr, stdout keeps the delivery.
    const renderer = new HyperFrames({ ...place, scope: quiet, stdout: io.stderr, stderr: io.stderr })
    return finish(await contentMain(argv, io, { cwd: place.cwd, renderer: speaking(renderer, (message, code) => new ContentError(message, code)) }))
  }
  if (COMPOSE.includes(name!)) {
    const renderer = new HyperFrames({ ...place, scope: quiet, stdout: io.stdout, stderr: io.stderr })
    return finish(await composeMain(argv, io, { cwd: place.cwd, renderer: speaking(renderer, (message, code) => new ComposeError(message, code)) }))
  }
  if (name === 'browser') {
    if (argv.length !== 2 || argv[1] !== 'ensure') throw usage()
    io.stderr(`forge-render: installing the browser of HyperFrames into ${browserHome(place.env ?? process.env)}\n`)
    return ensureBrowser(place.env ?? process.env, place.installer)
  }
  if (argv.slice(0, 3).some((arg) => HELP.includes(arg))) {
    if (name === 'fill' || name === 'render') return USAGE
    throw usage()
  }
  const warn = (line: string): void => io.stderr(line + '\n')
  const scope = await openScope(place.cwd, { cwd: place.cwd, warn })
  ready(scope)
  const example = argv.some((arg) => EXAMPLE.includes(arg))
  let content = example ? scope.config.examples : scope.config.content
  let out = example ? scope.config.examples : scope.config.renders
  const chosen = argv.filter((arg) => FOLDERS.some((prefix) => arg.startsWith(prefix)))
  for (const arg of chosen) {
    const given = arg.slice(arg.indexOf('=') + 1)
    if (arg.startsWith('--content=')) content = pypath.normal(given)
    else out = pypath.normal(given)
  }
  const args = argv.filter((arg) => !EXAMPLE.includes(arg) && !chosen.includes(arg))
  const renderer = new HyperFrames({ ...place, scope, stdout: io.stdout, stderr: io.stderr })
  const [command, cf, piece, ...rest] = args
  if (cf === undefined || rest.length) throw usage()
  if (command === 'fill' && piece === undefined) {
    await renderer.prepare(cf, content, out, postFormats.required(cf, content, scope.config))
    return null
  }
  if (command === 'render' && piece === undefined) {
    const formats = postFormats.required(cf, content, scope.config)
    await renderer.prepare(cf, content, out, formats)
    await renderer.render(cf, content, out, [...postFormats.required(cf, content, scope.config), CAPTION])
    return pypath.join(out, cf)
  }
  if (command === 'render' && piece !== undefined && Object.hasOwn(PARTS, piece)) {
    // The caption comes from copy.json and facts.json: no projects to compose.
    const part = PARTS[piece]!
    if (part !== CAPTION) await renderer.prepare(cf, content, out, [part])
    await renderer.render(cf, content, out, [part])
    return pypath.join(out, cf)
  }
  throw usage()
}

/** The exit of a delegated command line, already printed. */
function finish(code: number): null {
  if (code) throw new Delegated(code)
  return null
}

/** The exit code of a delegated command line, whose stop it printed itself. */
class Delegated extends Error {
  readonly code: number
  constructor(code: number) {
    super(String(code))
    this.code = code
  }
}
