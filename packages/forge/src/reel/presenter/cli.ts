import { brand, ConfigError, config, pypath, type Presenter } from '../../project/index.ts'
import { PresenterError } from './errors.ts'
import { eyelids } from './eyelids.ts'
import { importMascot } from './import-mascot.ts'
import { mouths } from './mouths.ts'
import { expressions, outfit, TOOLS, type Tools } from './outfit.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs: the current folder, and how the external tools of `outfit` and
 * `expressions` (magick, uvx) are run. */
export interface Place {
  cwd: string
  tools: Tools
}

export const USAGE = `Usage: forge-presenter outfit <sheet> <name>                # the six cut-out poses of an outfit from its 3×2 sheet (magick and uvx)
       forge-presenter expressions <sheet> <outfit> <1-4>   # the six half-length expressions of sheet n (magick and uvx)
       forge-presenter mouths <sheet> <outfit> <pose>       # the six mouth patches of a talking pose and its fit file, from its 4×2 mouth sheet
       forge-presenter eyelids <sheet> <outfit> <pose>      # the eyelid patch of a talking pose, into its fit file, from its 2×1 eyelid sheet
       forge-presenter import-mascot <mascot folder> <outfit> [--force]  # a Talking Explainer mascot as an outfit`

/** The help options, as the first argument or right after the command. */
const HELP = ['--help', '-h']
export const COMMANDS = ['outfit', 'expressions', 'mouths', 'eyelids', 'import-mascot']
/** The older command name ReelForge still takes. */
const ALIASES: Record<string, string> = { espressioni: 'expressions' }
/** The engine options ReelForge strips from every command line: the trial post and the chosen
 * folders. */
const EXAMPLE = ['--example', '--esempio']
const FOLDERS = ['--content=', '--out=']
const PROVIDER = '--provider='
const DRAWING = ['illustration', 'image']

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

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd(), tools: TOOLS }): Promise<number> {
  try {
    const printed = await run(argv, place, (line) => io.stderr(line + '\n'))
    if (printed !== null) io.stdout(printed + '\n')
    return 0
  } catch (error) {
    if (error instanceof Exit) {
      if (error.text) io.stderr(error.text + '\n')
      return error.code
    }
    if (error instanceof PresenterError || error instanceof ConfigError) {
      io.stderr(error.message + '\n')
      return 1
    }
    throw error
  }
}

const usage = (): Exit => new Exit(2, USAGE)

async function run(argv: string[], place: Place, warn: (line: string) => void): Promise<string | null> {
  const cwd = pypath.resolve(place.cwd, '/')
  // The help, as the command or its first option, needs no project.
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    const command = ALIASES[argv[0]!] ?? argv[0]!
    if (HELP.includes(command) || COMMANDS.includes(command)) return USAGE
    throw usage()
  }
  const pack = ready(cwd, warn)
  let args = argv.filter((arg) => !EXAMPLE.includes(arg) && !FOLDERS.some((prefix) => arg.startsWith(prefix)))
  if (args.length) args = [ALIASES[args[0]!] ?? args[0]!, ...args.slice(1)]
  if (COMMANDS.includes(args[0]!) && args.some((arg) => arg.startsWith(PROVIDER))) {
    throw new PresenterError(`${PROVIDER}<name> is only for the commands that draw images: ${DRAWING.join(', ')}`)
  }
  const presenter = (): Presenter => {
    if (pack.presenter === null) throw new PresenterError('the brand pack has no presenter ([presenter] in brand.toml)')
    return pack.presenter
  }
  const [command, ...rest] = args
  if (command === 'outfit' && rest.length === 2) return outfit(presenter(), rest[0]!, rest[1]!, cwd, place.tools)
  if (command === 'expressions' && rest.length === 3 && ['1', '2', '3', '4'].includes(rest[2]!)) {
    return expressions(presenter(), rest[0]!, rest[1]!, Number(rest[2]), cwd, place.tools)
  }
  if (command === 'mouths' && rest.length === 3) return mouths(presenter(), rest[0]!, rest[1]!, rest[2]!, cwd)
  if (command === 'eyelids' && rest.length === 3) return eyelids(presenter(), rest[0]!, rest[1]!, rest[2]!, cwd)
  if (command === 'import-mascot' && (rest.length === 2 || (rest.length === 3 && rest[2] === '--force'))) {
    return importMascot(presenter(), rest[0]!, rest[1]!, rest.length === 3, cwd)
  }
  throw usage()
}

/** Reads reelforge.toml and the brand pack before any command: without them, or with a missing
 * field, the command stops with one line. */
function ready(cwd: string, warn: (line: string) => void): brand.Brand {
  try {
    const project = config.load(cwd)
    return brand.load(project.brand, project.root, warn)
  } catch (error) {
    if (error instanceof ConfigError) throw new Exit(1, error.message)
    throw error
  }
}

