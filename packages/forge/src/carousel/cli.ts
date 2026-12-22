/**
 * The command line, `forge-reader-test variants check|record|rank|pick|unpick`: ReelForge's
 * `reelforge variants …` (cli.py `_variants`), run in the project found from the current folder,
 * with the engine options --example, --content=<dir> and --out=<dir>.
 */

import { readFileSync } from 'node:fs'
import { ModelsError, openScope, type Scope } from '../models/index.ts'
import { ConfigError, py, pypath } from '../project/index.ts'
import { ReaderTestError } from '../reader/errors.ts'
import { checkJson, checkReport, pick, rank, rankJson, rankReport, ready, record, status, unpick, type PickOptions, type Run } from '../reader/reader-test.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs: the current folder (that of the process for relative paths),
 * standard input for `record … -` and the clock of `pick` and `unpick`, the system's unless a
 * test gives its own. */
export interface Place {
  cwd: string
  stdin?: () => Promise<string>
  now?: () => Date
}

export const USAGE = `Usage: forge-reader-test variants check <name> [--json]
         # the reader test ([reader_test] of reelforge.toml, the brief's [reader_test] over it): the
         # effective settings, the text variants in <renders>/<name>/variants/NN/copy.json checked
         # (the rules of check, exact duplicates), for each one the JSON its reader sees and the
         # request to a fresh reader per profile, the readings still missing
       forge-reader-test variants record <name> <id> <profile> <answer.json|-> [--opinion]
         # one reader's answer, checked and kept with the text it read as its next reading; one
         # more than asked stops: --opinion keeps it, shown by rank, never counted
       forge-reader-test variants rank <name> [--json]
         # the finalists, strictly above the threshold of every profile, with what each reader
         # understood and the opinions, and finalists.zip; none: the recurring problems, exit 1
       forge-reader-test variants pick <name> <id> [--prune] [--below "<reason>"] [--by <name>]
         # the finalist chosen into the post's copy.json among the drafts, with the decision in
         # choice.json; --below picks a variant every reader read that is not a finalist, with the
         # author's reason; --prune removes the other variants, their readings and the zip
       forge-reader-test variants unpick <name>
         # the choice undone (kept in variants/choices/), copy.json as it is
Engine options: --example (the trial posts of examples/), --content=<dir>, --out=<dir>.
The readers are simulated: this command writes their requests and reads their answers, it never calls them.`

const HELP = ['--help', '-h']
const EXAMPLE = ['--example', '--esempio']
const FOLDERS = ['--content=', '--out=']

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

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd() }): Promise<number> {
  try {
    const printed = await run(argv, io, place)
    io.stdout(printed.text + '\n')
    return printed.code
  } catch (error) {
    if (error instanceof Exit) {
      io.stderr(error.text + '\n')
      return error.code
    }
    if (error instanceof ReaderTestError || error instanceof ConfigError || error instanceof ModelsError || (error instanceof Error && error.name === 'BrandError')) {
      io.stderr(error.message + '\n')
      return 1
    }
    throw error
  }
}

async function run(argv: string[], io: Io, place: Place): Promise<{ text: string; code: number }> {
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    if (HELP.includes(argv[0]!) || argv[0] === 'variants') return { text: USAGE, code: 0 }
    throw usage()
  }
  const scope = await opened(place.cwd, io)
  ready(scope)
  // The engine options: the trial posts (--example) or the chosen folders, as given.
  const example = argv.some((arg) => EXAMPLE.includes(arg))
  let content = example ? scope.config.examples : scope.config.content
  let out = example ? scope.config.examples : scope.config.renders
  const chosen = argv.filter((arg) => FOLDERS.some((prefix) => arg.startsWith(prefix)))
  for (const arg of chosen) {
    const [name, given] = [arg.slice(2, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]
    if (name === 'content') content = pypath.normal(given)
    else out = pypath.normal(given)
  }
  const args = argv.filter((arg) => !EXAMPLE.includes(arg) && !chosen.includes(arg))
  if (args[0] !== 'variants') throw usage()
  return variants(args.slice(1), content, out, { scope, ...(place.now ? { now: place.now } : {}) }, place)
}

async function opened(cwd: string, io: Io): Promise<Scope> {
  return openScope(cwd, { cwd, warn: (line) => io.stderr(line + '\n') })
}

async function variants(args: string[], content: string, out: string, run: Run, place: Place): Promise<{ text: string; code: number }> {
  const [command, cf, ...rest] = args
  if (cf === undefined) throw usage()
  if (command === 'check' && (rest.length === 0 || (rest.length === 1 && rest[0] === '--json'))) {
    const state = status(cf, content, out, run)
    return { text: rest.length ? py.dumps(checkJson(state, cf, out), 2, true) : checkReport(state, cf), code: 0 }
  }
  if (command === 'record' && (rest.length === 3 || (rest.length === 4 && rest[3] === '--opinion'))) {
    const [variant, profile, answer] = rest as [string, string, string]
    const text = answer === '-' ? await (place.stdin ?? readStdin)() : readAnswer(answer)
    return { text: record(cf, variant, profile, text, content, out, run, { opinion: rest.length === 4 }), code: 0 }
  }
  if (command === 'rank' && (rest.length === 0 || (rest.length === 1 && rest[0] === '--json'))) {
    const ranking = rank(cf, content, out, run)
    const text = rest.length ? py.dumps(rankJson(cf, out, ranking), 2) : rankReport(cf, out, ranking)
    return { text, code: ranking.finalists.length ? 0 : 1 }
  }
  if (command === 'pick' && rest.length >= 1) {
    const [variant, ...flags] = rest as [string, ...string[]]
    return { text: pick(cf, variant, content, out, run, pickOptions(flags)), code: 0 }
  }
  if (command === 'unpick' && rest.length === 0) return { text: unpick(cf, content, out, run), code: 0 }
  throw usage()
}

/** The options of `variants pick`: --prune, --below "<reason>", --by <name>, each once. */
export function pickOptions(flags: readonly string[]): PickOptions {
  const options: PickOptions = {}
  const rest = [...flags]
  while (rest.length) {
    const flag = rest.shift()!
    if (flag === '--prune' && options.prune === undefined) options.prune = true
    else if ((flag === '--below' || flag === '--by') && rest.length && !rest[0]!.startsWith('--') && options[flag === '--below' ? 'below' : 'by'] === undefined) {
      options[flag === '--below' ? 'below' : 'by'] = rest.shift()!
    } else {
      throw new ReaderTestError(`variants pick: «${flag}» is not an option, they are --prune, --below "<reason>", --by <name>`)
    }
  }
  return options
}

function readAnswer(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    throw new ReaderTestError(py.oserror(error, file))
  }
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
