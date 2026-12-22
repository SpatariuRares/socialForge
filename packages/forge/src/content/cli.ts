/**
 * The command line, `forge-content check|deliver|handoff|approve|mark-published|facts|hook-check`:
 * ReelForge's `reelforge` commands of the same names (cli.py), run in the project found from the
 * current folder, with the engine options --example, --content=<dir> and --out=<dir>. The render
 * and git are not here: `deliver` renders through the Renderer of `Place` (none: it stops when a
 * render is needed) and `approve`/`mark-published` save a move through `onTransition`, which the
 * bin plugs in with packages/repository's git.
 */

import { AssetsReadError } from '../assets/index.ts'
import { ModelsError, openScope, PyException, type Scope } from '../models/index.ts'
import { ConfigError, py, pyjson, pypath, states as projectStates } from '../project/index.ts'
import { ReaderTestError } from '../reader/errors.ts'
import { ready } from '../reader/reader-test.ts'
import { checked } from './check.ts'
import type { Spawn } from './checks.ts'
import { asDict, deliver, text as deliveryText, type VideoSize, type ZipStamp } from './delivery.ts'
import { ContentError, DeliveryError } from './errors.ts'
import { write as writeFacts } from './facts.ts'
import * as handoff from './handoff.ts'
import * as hook from './hook.ts'
import { CAPTION, NO_RENDERER, type Renderer } from './renderer.ts'
import { textRules } from './rules.ts'
import { approve, markPublished, note, type OnTransition } from './states.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs and what it plugs in: the current folder, standard input (for
 * hook-check), the Renderer of `deliver`, the repository hook of the moves, and what the tests
 * fix (the time and mode of the files in the zip, the command `hook-check` runs, how commands are
 * spawned, the size of a video slide). */
export interface Place {
  cwd: string
  stdin?: () => Promise<string>
  renderer?: Renderer
  onTransition?: OnTransition
  zipStamp?: ZipStamp
  checkCommand?: readonly string[]
  spawn?: Spawn
  video?: VideoSize
}

export const USAGE = `Usage: forge-content check <name>
         # the rules on copy.json and facts.json, without composing the projects, then the project
         # checks of [checks] in reelforge.toml (exit 3 when they could not run); also the formats
         # and the series of the post, the assets of its carousel ([[assets.required]] of
         # brand.toml, assets.json of the post), the inspiration of facts.json never cited, and the
         # visible text of a post whose reader test picked a variant
       forge-content facts <type> <id>
         # facts.json of the post from the source of its type (post_types of reelforge.toml), among
         # the drafts or in the folder of its state
       forge-content deliver <name> [--force] [--json]
         # check, render again only what changed or is missing (through the Renderer: none here,
         # so a render needed stops), check order, number and size of the slides, then
         # <renders>/<name>/delivery/ with slides/01.jpg…, caption.txt, preview.html and <name>.zip;
         # --json every absolute path; --force renders everything again
       forge-content handoff <post> [--json]
       forge-content handoff --approved [--json]
         # the live Handoff contract of one post or of every approved post, with the state, the
         # formats and the readiness; problems names each missing, empty or extra slide
       forge-content approve <name>
       forge-content mark-published <name>
         # the post from the drafts to the approved, or to the published; in a content folder that
         # is a git repo, the move committed with git, then pushed by FORGE_PUSH (never, ask:
         # forge-repository push names the command, always: as ReelForge)
       forge-content hook-check
         # the Claude Code plugin hook: check on the post of the file in the PostToolUse payload
         # on stdin; exit 2 with broken rules or failing checks, 0 with stderr if checks could
         # not run
Engine options: --example (the trial posts of examples/), --content=<dir>, --out=<dir>.`

const HELP = ['--help', '-h']
const EXAMPLE = ['--example', '--esempio']
const FOLDERS = ['--content=', '--out=']
const PROVIDER = '--provider='
const COMMANDS = ['check', 'facts', 'deliver', 'handoff', 'approve', 'mark-published', 'hook-check']

class Exit extends Error {
  readonly code: number
  readonly text: string | null

  constructor(code: number, text: string | null) {
    super(text ?? '')
    this.code = code
    this.text = text
  }
}

const usage = (): Exit => new Exit(2, USAGE)

/** The errors a command turns into one line and exit code 1 (or its own code). */
function oneLine(error: unknown): [string, number] | null {
  if (error instanceof ContentError) return [error.message, error.code]
  if (error instanceof ReaderTestError || error instanceof ConfigError || error instanceof ModelsError) return [error.message, 1]
  if (error instanceof projectStates.StateError || error instanceof AssetsReadError) return [error.message, 1]
  if (error instanceof Error && error.name === 'BrandError') return [error.message, 1]
  // ReelForge's traceback, in its last line.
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
      if (error.text !== null) io.stderr(error.text + '\n')
      return error.code
    }
    const found = oneLine(error)
    if (found === null) throw error
    io.stderr(found[0] + '\n')
    return found[1]
  }
}

async function run(argv: string[], io: Io, place: Place): Promise<string | null> {
  // The plugin hook finds its project from the edited file, not from the current folder.
  if (argv.length === 1 && argv[0] === 'hook-check') {
    const payload = await (place.stdin ?? readStdin)()
    const options: hook.HookOptions = {}
    if (place.checkCommand) options.command = place.checkCommand
    if (place.spawn) options.spawn = place.spawn
    const code = hook.run(payload, io.stderr, options)
    if (code) throw new Exit(code, null)
    return null
  }
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    if (HELP.includes(argv[0]!) || COMMANDS.includes(argv[0]!)) return USAGE
    throw usage()
  }
  const warn = (line: string): void => io.stderr(line + '\n')
  let scope = await openScope(place.cwd, { cwd: place.cwd, warn })
  // [texts] rules, loaded when they are TypeScript or JavaScript (rules.ts): check adds their
  // caption problems.
  if (scope.texts.rules.length) {
    const { captionRules } = await textRules(scope.config, scope.texts)
    if (captionRules) scope = await openScope(place.cwd, { cwd: place.cwd, warn: () => {}, captionRules })
  }
  ready(scope)
  const example = argv.some((arg) => EXAMPLE.includes(arg))
  let content = example ? scope.config.examples : scope.config.content
  let out = example ? scope.config.examples : scope.config.renders
  const chosen = argv.filter((arg) => FOLDERS.some((prefix) => arg.startsWith(prefix)))
  for (const arg of chosen) {
    const [name, given] = [arg.slice(2, arg.indexOf('=')), arg.slice(arg.indexOf('=') + 1)]
    if (name === 'content') content = pypath.normal(given)
    else out = pypath.normal(given)
  }
  let args = argv.filter((arg) => !EXAMPLE.includes(arg) && !chosen.includes(arg))
  if (args.length && COMMANDS.includes(args[0]!) && args.some((arg) => arg.startsWith(PROVIDER))) {
    throw new ContentError(`${PROVIDER}<name> is only for the commands that draw images: illustration, image`)
  }
  return command(args, content, out, scope, io, place)
}

async function command(args: string[], content: string, out: string, scope: Scope, io: Io, place: Place): Promise<string> {
  const [name, cf, ...rest] = args
  const json = (value: py.Json): string => py.dumps(value, 2)
  if (name === 'check' && cf !== undefined && !rest.length) return checked(cf, content, out, scope, spawnOf(place))
  if (name === 'facts' && cf !== undefined && rest.length === 1) return writeFacts(scope.config, cf, rest[0]!, scope.brand.facts, place.spawn)
  if (name === 'deliver' && cf !== undefined && !cf.startsWith('-') && rest.every((flag) => flag === '--force' || flag === '--json')) {
    checked(cf, content, out, scope, spawnOf(place))
    const renderer = place.renderer ?? NO_RENDERER
    const again = async (parts: readonly string[]): Promise<void> => {
      const media = parts.filter((part) => part !== CAPTION)
      if (media.length) await renderer.prepare(cf, content, out, media)
      await renderer.render(cf, content, out, parts)
    }
    let done
    try {
      done = await deliver(cf, content, out, scope, { render: again, force: rest.includes('--force'), renderer, ...(place.video ? { video: place.video } : {}), ...(place.zipStamp ? { zipStamp: place.zipStamp } : {}) })
    } catch (error) {
      if (error instanceof DeliveryError) throw new ContentError(`${cf}: the delivery is not ready\n${error.message}`)
      throw error
    }
    return rest.includes('--json') ? json(asDict(done)) : deliveryText(done)
  }
  if (name === 'handoff' && cf === '--approved' && (!rest.length || (rest.length === 1 && rest[0] === '--json'))) {
    const found = handoff.approved(content, out, scope)
    return rest.length ? json(found) : handoff.approvedText(found)
  }
  if (name === 'handoff' && cf !== undefined && !cf.startsWith('-') && (!rest.length || (rest.length === 1 && rest[0] === '--json'))) {
    const item = handoff.inspect(cf, content, out, scope)
    return rest.length ? json(item) : handoff.text(item)
  }
  if ((name === 'approve' || name === 'mark-published') && cf !== undefined && !rest.length) {
    const move = await (name === 'approve' ? approve : markPublished)(scope.config, cf, content, place.onTransition ?? null)
    if (move.unsaved) throw new ContentError(note(move, cf))
    return note(move, cf)
  }
  throw usage()
}

const spawnOf = (place: Place): { spawn?: Spawn } => (place.spawn ? { spawn: place.spawn } : {})

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
