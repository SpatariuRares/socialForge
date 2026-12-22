/**
 * `reelforge`: ReelForge 0.16.0's command line (cli.py `main` and `run`), every command run by
 * the package of this repository that ported it (commands.ts), in process, through its `main`:
 * stdout, stderr and the exit code are that main's. The shim does what cli.py does around the
 * commands, in its order:
 *
 * 1. `hook-check` alone, then `init`, before anything else (content, project);
 * 2. the help (`--help`, `-h` as the command or its first option): ReelForge's USAGE on stdout for
 *    a known command, `provider`'s own usage, USAGE on stderr and exit 1 for an unknown one;
 * 3. `provider`, which runs without the brand pack (project);
 * 4. the project read before any command (reelforge.toml, the brand pack, its blocks and models):
 *    a stop is one line, exit 1;
 * 5. the engine options (--example, --esempio, --content=, --out=), the aliases, `--provider=`
 *    (only for illustration and image, once);
 * 6. the command line matched as cli.run matches it; no match: USAGE on stderr, exit 1, as
 *    ReelForge's `sys.exit(USAGE)`.
 *
 * A package that still finds the command line wrong prints its own usage and exits 2; the shim
 * prints ReelForge's text there (USAGE, or the line of `variants`, `three`, `provider`) and exits
 * 1. `approve` and `mark-published` commit through packages/repository (`FORGE_PUSH`), `fill`,
 * `render`, `deliver`, `sync`, `reference` and `three` render through packages/render.
 */

import { main as composeMain, type Place as ComposePlace } from '../compose/index.ts'
import { main as contentMain, type Place as ContentPlace } from '../content/index.ts'
import { FFMPEG, main as mediaMain, type MediaProbe } from '../media/index.ts'
import { main as mediaGenMain, type Place as MediaGenPlace } from '../reel/index.ts'
import { loadBlocks, loadModels, ModelsError, openScope, PyException } from '../models/index.ts'
import { main as presenterMain, outfit, type Place as PresenterPlace } from '../reel/presenter/index.ts'
import { brand as projectBrand, brandTexts, config as projectConfig, ConfigError, main as projectMain, pyjson, type Place as ProjectPlace } from '../project/index.ts'
import { main as readerTestMain, ReaderTestError, ready, type Place as ReaderTestPlace } from '../carousel/index.ts'
import { main as renderMain, type Place as RenderPlace } from '../render/index.ts'
import { gitTransition, type Push } from '../repository/index.ts'
import { tmpdir } from 'node:os'
import { ALIASES, COMMANDS, notPorted, NOT_PORTED, type Target } from './commands.ts'
import { INIT_HELP, PROVIDER_USAGE, THREE_USAGE, USAGE, VARIANTS_USAGE } from './usage.ts'
import { VERSION } from './version.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs and what a program or a test plugs in: the current folder, the
 * push setting of approve and mark-published (over FORGE_PUSH), and the Place each package's
 * main gets (merged over the shim's defaults: the tests give their fakes there). */
export interface Place {
  cwd: string
  push?: Push
  project?: Partial<ProjectPlace>
  media?: MediaProbe
  presenter?: Partial<PresenterPlace>
  mediaGen?: Partial<MediaGenPlace>
  readerTest?: Partial<ReaderTestPlace>
  /** With a `renderer`, deliver runs through content's main with it, not through render's. */
  content?: Partial<ContentPlace>
  /** With a `renderer`, sync, reference and three run through compose's main with it. */
  compose?: Partial<ComposePlace>
  render?: Partial<RenderPlace>
}

const HELP = ['--help', '-h']
const EXAMPLE = ['--example', '--esempio']
const FOLDERS = ['--content=', '--out=']
const PROVIDER = '--provider='
const DRAWING = ['illustration', 'image']
const KINDS = ['sheets', 'memes', 'illustrations', 'fogli', 'meme', 'illustrazioni']
const PARTS = ['reel', 'carousel', 'image', 'caption', 'carosello', 'immagine', 'didascalia']
/** cli.COMMANDS: the first word of each line of USAGE. */
const KNOWN = new Set([...USAGE.matchAll(/^ {4}(\w[\w-]*)/gm)].map((found) => found[1]!))

class Stop extends Error {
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

/** Runs `reelforge <argv>` and returns its exit code. */
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd() }): Promise<number> {
  try {
    return await run(argv, io, place)
  } catch (error) {
    if (error instanceof Stop) {
      io.stderr(error.text + '\n')
      return error.code
    }
    throw error
  }
}

const usage = (): Stop => new Stop(1, USAGE)

async function run(argv: string[], io: Io, place: Place): Promise<number> {
  // The plugin hook finds its project from the edited file, not from the current folder.
  if (argv.length === 1 && argv[0] === 'hook-check') return dispatch('hook-check', argv, io, place)
  // init makes the configuration the other commands read: it runs without one.
  if (argv[0] === 'init') {
    // On a configured project init prints it, whatever the arguments; otherwise argparse's
    // help, from any position among them.
    if (argv.slice(1).some((arg) => HELP.includes(arg)) && !configured(place.cwd)) {
      io.stdout(INIT_HELP + '\n')
      return 0
    }
    return dispatch('init', argv, io, place)
  }
  // The help, as the command or its first option, needs no project.
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    const command = ALIASES[argv[0]!] ?? argv[0]!
    if (command === 'provider') io.stdout(PROVIDER_USAGE + '\n')
    else if (HELP.includes(command) || KNOWN.has(command)) io.stdout(USAGE + '\n')
    else throw usage()
    return 0
  }
  // provider reads and changes only reelforge.toml: it runs without the brand pack.
  if (argv[0] === 'provider') return dispatch('provider', argv, io, place)
  const warnings = await readied(place.cwd)
  const flush = (): void => warnings.forEach((line) => io.stderr(line + '\n'))
  const chosen = argv.filter((arg) => FOLDERS.some((prefix) => arg.startsWith(prefix)))
  let args = argv.filter((arg) => !EXAMPLE.includes(arg) && !chosen.includes(arg))
  if (args.length) args = [ALIASES[args[0]!] ?? args[0]!, ...args.slice(1)]
  if (args.length && KNOWN.has(args[0]!)) {
    const given = args.filter((arg) => arg.startsWith(PROVIDER))
    if (given.length) {
      flush()
      if (!DRAWING.includes(args[0]!)) throw new Stop(1, `${PROVIDER}<name> is only for the commands that draw images: ${DRAWING.join(', ')}`)
      if (given.length > 1) throw new Stop(1, `${PROVIDER}<name> is given twice: give it once`)
      args = args.filter((arg) => arg !== given[0])
    }
  }
  const command = matched(args)
  if (command === null) {
    flush()
    throw usage()
  }
  if (Object.hasOwn(NOT_PORTED, command)) {
    flush()
    throw new Stop(1, notPorted(command))
  }
  // The name of the command as the package knows it, the rest as given.
  const at = argv.findIndex((arg) => !EXAMPLE.includes(arg) && !chosen.includes(arg))
  const forwarded = argv.map((arg, i) => (i === at ? command : arg))
  if (COMMANDS[command]!.target === 'media') {
    // ReelForge's ready() said the warnings of brand.toml; forge-media reads no project.
    flush()
    return dispatch(command, args, io, place)
  }
  return dispatch(command, forwarded, io, place)
}

/** Whether a reelforge.toml is found from `cwd` (init.main's `config.find`). */
function configured(cwd: string): boolean {
  try {
    projectConfig.find(cwd)
    return true
  } catch {
    return false
  }
}

/** The project read as cli.ready reads it, its warnings kept (the package that runs the command
 * says them again when it reads the project); a stop is one line, exit 1, after the warnings. */
async function readied(cwd: string): Promise<string[]> {
  const warnings: string[] = []
  try {
    // cli.ready reads reelforge.toml, the brand pack, its blocks and its models, not the [texts]
    // of brand.toml (read when a command needs them); openScope reads them too, so a brand pack
    // whose texts do not hold is read here without them.
    const config = projectConfig.load(cwd, cwd)
    let texts = true
    try {
      brandTexts.load(config.brand)
    } catch {
      texts = false
    }
    if (texts) ready(await openScope(cwd, { cwd, warn: (line) => warnings.push(line) }))
    else {
      const pack = projectBrand.load(config.brand, config.root, (line) => warnings.push(line))
      if (pack.blocks !== null) await loadBlocks(pack.blocks, (line) => warnings.push(line))
      if (pack.models !== null) await loadModels(pack.models, (line) => warnings.push(line))
    }
  } catch (error) {
    const line = oneLine(error)
    if (line === null) throw error
    throw new Stop(1, [...warnings, line].join('\n'))
  }
  return warnings
}

function oneLine(error: unknown): string | null {
  if (error instanceof ConfigError || error instanceof ModelsError || error instanceof ReaderTestError) return error.message
  if (error instanceof Error && error.name === 'BrandError') return error.message
  if (error instanceof PyException) return `${error.type}: ${error.message}`
  if (error instanceof pyjson.JSONDecodeError) return `json.decoder.JSONDecodeError: ${error.message}`
  return null
}

/** The command of `args` as cli.run matches it, or null (a wrong command line). */
export function matched(args: readonly string[]): string | null {
  const [name, a, b, c, ...more] = args
  const n = args.length
  const not = (value: string | undefined): boolean => value !== undefined && !value.startsWith('-')
  switch (name) {
    case 'info':
      return n === 1 || (n === 2 && a === '--json') ? name : null
    case 'sync':
    case 'reference':
      return n === 1 ? name : null
    case 'facts':
      return n === 3 ? name : null
    case 'check':
    case 'presenter-track':
    case 'fill':
    case 'approve':
    case 'mark-published':
    case 'motion':
    case 'loudness':
      return n === 2 ? name : null
    case 'variants':
    case 'three':
    case 'montage':
      return name
    case 'render':
      return n === 2 || (n === 3 && PARTS.includes(b!)) ? name : null
    case 'deliver':
      return n >= 2 && not(a) && args.slice(2).every((flag) => flag === '--force' || flag === '--json') ? name : null
    case 'record':
      return n >= 2 && not(a) ? name : null
    case 'handoff':
      if (a === '--approved') return n === 2 || (n === 3 && b === '--json') ? name : null
      return (n === 2 || (n === 3 && b === '--json')) && not(a) ? name : null
    case 'illustration':
      return n === 3 ? name : null
    case 'image':
      return n >= 4 && KINDS.includes(a!) ? name : null
    case 'outfit':
      return n === 3 ? name : null
    case 'expressions':
      return n === 4 && ['1', '2', '3', '4'].includes(c!) ? name : null
    case 'mouths':
    case 'eyelids':
      return n === 4 ? name : null
    case 'import-mascot':
      return n === 3 || (n === 4 && c === '--force' && !more.length) ? name : null
    default:
      return null
  }
}

/** Standard error with the usage of a package held back: on exit 2 the shim prints ReelForge's
 * text instead, exit 1. */
function guarded(io: Io): { io: Io; held: () => string | null; flush: () => void } {
  let held: string | null = null
  const usage = (text: string): boolean => text.startsWith('Usage: forge-') || text.startsWith('usage: forge-') || text === THREE_USAGE + '\n' || text === PROVIDER_USAGE + '\n'
  return {
    io: {
      stdout: io.stdout,
      stderr: (text) => {
        if (held === null && usage(text)) held = text
        else io.stderr(text)
      },
    },
    held: () => held,
    flush: () => {
      if (held !== null) io.stderr(held)
    },
  }
}

/** The text ReelForge prints for a wrong command line of `command`. */
function wrong(command: string): string {
  if (command === 'variants') return VARIANTS_USAGE
  if (command === 'three') return THREE_USAGE
  if (command === 'provider') return PROVIDER_USAGE
  return USAGE
}

async function dispatch(command: string, argv: string[], io: Io, place: Place): Promise<number> {
  const guard = guarded(io)
  const code = await call(COMMANDS[command]!.target, command, argv, guard.io, place)
  if (code === 2 && guard.held() !== null) {
    io.stderr(wrong(command) + '\n')
    return 1
  }
  guard.flush()
  return code
}

function call(target: Target, command: string, argv: string[], io: Io, place: Place): Promise<number> {
  const cwd = place.cwd
  switch (target) {
    case 'project':
      return projectMain(argv, io, { cwd, tmpdir: tmpdir(), engine: VERSION, ...place.project })
    case 'media':
      return mediaMain(argv, io, place.media ?? FFMPEG)
    case 'presenter':
      return presenterMain(argv, io, { cwd, tools: outfit.TOOLS, ...place.presenter })
    case 'media-gen':
      return mediaGenMain(argv, io, { cwd, ...place.mediaGen })
    case 'reader-test':
      return readerTestMain(argv, io, { cwd, ...place.readerTest })
    case 'content':
      if (command === 'deliver' && !place.content?.renderer) return renderMain(argv, io, { cwd, ...place.render })
      return contentMain(argv, io, { cwd, onTransition: gitTransition({ ...(place.push ? { push: place.push } : {}), say: (line) => io.stderr(line + '\n') }), ...place.content })
    case 'compose':
      if (!place.compose?.renderer) return renderMain(argv, io, { cwd, ...place.render })
      return composeMain(argv, io, { cwd, ...place.compose })
    case 'render':
      return renderMain(argv, io, { cwd, ...place.render })
  }
}
