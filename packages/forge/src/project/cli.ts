import * as brand from './brand.ts'
import * as brandTexts from './brand-texts.ts'
import { ConfigError, find, load, type Config } from './config.ts'
import * as info from './info.ts'
import * as init from './init.ts'
import * as provider from './provider.ts'
import { resolve } from './pypath.ts'
import { tmpdir } from 'node:os'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs: the current folder, and the folder of the temporary files. */
export interface Place {
  cwd: string
  tmpdir: string
  /** The engine version `info` reports (info.ENGINE): packages/reelforge gives its own. */
  engine?: string
}

export const USAGE = `Usage: forge-project init [answers…]              # a new project here: reelforge.toml and a brand pack skeleton
       forge-project info [--json]                # the resolved project: root, folders, states, page, brand pack
       forge-project provider                     # each kind of work with its Provider and the ones known
       forge-project provider set <kind> <name>   # changes the Provider of a kind in [providers]`

/** The help options, as the first argument or right after the command. */
const HELP = ['--help', '-h']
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
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd(), tmpdir: tmpdir() }): Promise<number> {
  const out = (text: string): void => io.stdout(text + '\n')
  const err = (text: string): void => io.stderr(text + '\n')
  try {
    run(argv, out, err, place)
    return 0
  } catch (error) {
    if (error instanceof Exit) {
      if (error.text) err(error.text)
      return error.code
    }
    throw error
  }
}

const usage = (): Exit => new Exit(2, USAGE)
/** sys.exit(message): the message on stderr, exit 1. */
const stop = (message: string): Exit => new Exit(1, message)

function run(argv: string[], out: (text: string) => void, err: (text: string) => void, place: Place): void {
  const cwd = resolve(place.cwd, '/')
  // init makes the configuration the other commands read: it runs without one.
  if (argv[0] === 'init') {
    try {
      out(init.run(argv.slice(1), cwd, place.tmpdir, err))
    } catch (error) {
      if (error instanceof init.HelpRequested) return out(init.HELP)
      if (error instanceof init.InitError) throw stop(`reelforge init: ${error.message}`)
      throw error
    }
    return
  }
  // The help, as the command or its first option, needs no project.
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    if (argv[0] === 'provider') return out(provider.USAGE)
    if (HELP.includes(argv[0]!) || argv[0] === 'info') return out(USAGE)
    throw usage()
  }
  // provider reads and changes only reelforge.toml: it runs without the brand pack, so a wrong
  // Provider choice can be put right with it.
  if (argv[0] === 'provider') return providerCommand(argv.slice(1), out, cwd)
  const [config, pack] = ready(cwd, err)
  const args = argv.filter((arg) => !EXAMPLE.includes(arg) && !FOLDERS.some((prefix) => arg.startsWith(prefix)))
  const given = args.filter((arg) => arg.startsWith(PROVIDER))
  if (args[0] === 'info' && given.length) {
    throw stop(`${PROVIDER}<name> is only for the commands that draw images: ${DRAWING.join(', ')}`)
  }
  if (args[0] === 'info' && (args.length === 1 || (args.length === 2 && args[1] === '--json'))) {
    return infoCommand(config, pack, args[1] === '--json', out, err, place.engine)
  }
  throw usage()
}

/** Reads reelforge.toml and the brand pack before any command: without them, or with a missing
 * field, the command stops with one line. (The blocks and models of the brand pack are ReelForge's
 * to load.) */
function ready(cwd: string, err: (text: string) => void): [Config, brand.Brand] {
  try {
    const config = load(cwd)
    return [config, brand.load(config.brand, config.root, err)]
  } catch (error) {
    if (error instanceof ConfigError) throw stop(error.message)
    throw error
  }
}

function infoCommand(config: Config, pack: brand.Brand, asJson: boolean, out: (text: string) => void, err: (text: string) => void, engine?: string): void {
  let found: info.Described
  try {
    found = info.describe(config, pack, brandTexts.load(config.brand), engine)
  } catch (error) {
    if (error instanceof ConfigError || error instanceof brandTexts.BrandError) throw stop(error.message)
    throw error
  }
  out(asJson ? info.json(found) : info.text(found))
  for (const line of info.missing(found)) err(line)
}

function providerCommand(argv: string[], out: (text: string) => void, cwd: string): void {
  try {
    if (argv.length === 0) return out(provider.overview(cwd))
    if (argv.length === 3 && argv[0] === 'set') return out(provider.setProvider(find(cwd), argv[1]!, argv[2]!))
  } catch (error) {
    if (error instanceof ConfigError) throw stop(error.message)
    throw error
  }
  throw new Exit(2, provider.USAGE)
}
