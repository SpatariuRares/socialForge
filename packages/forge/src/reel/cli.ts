import { readFileSync } from 'node:fs'
import { brand, ConfigError, config as projectConfig, py, pypath, type Brand, type Config } from '../project/index.ts'
import { MediaError } from '../media/index.ts'
import './adapters.ts'
import { systemContext, type Context } from '../images/context.ts'
import { deleteKey, openKeyring, setKey, type OpenedStore } from '../images/credentials.ts'
import { MediaGenError } from '../images/errors.ts'
import { drafts, folderOf, generate, illustration, KINDS, type Drawing } from '../images/images.ts'
import { presenterTrack } from './visemes.ts'
import { load as loadVoice, project as describeProject } from './voice/speech-settings.ts'
import * as voice from './voice/voice.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
}

/** Where the command line runs: the current folder, and the context of the Providers (the
 * system's unless a test gives its own). */
export interface Place {
  cwd: string
  context?: (print: (line: string) => void) => Context
  /** The key given to `key set`: standard input unless a test gives its own. */
  stdin?: () => Promise<string>
  /** The credential store of `key set` and `key delete`: the system's unless a test gives its own. */
  keyStore?: () => Promise<OpenedStore>
}

export const USAGE = `Usage: forge-media-gen illustration <name> "<subject>"   # the illustration of a slide with the project's Image Provider, among the drafts
       forge-media-gen image <kind> <name> <prompt.txt> [references…]  # any image with the Image Provider: sheets, memes or illustrations
                              # illustration and image take --provider=<name>: another Image Provider of providers.images, for this run only
       forge-media-gen presenter-track <name>   # after the final audio: voice.wav analysed once into voices/presenter-track.json
       forge-media-gen voice lines <script.json> <folder>      # one line of speech per block of the script, checked; voice.wav and timings.json
       forge-media-gen voice take <folder> "<text>" [seeds…]   # variants of one sentence in <folder>/takes/
       forge-media-gen voice pick <folder> <n> <take.mp3>      # block n becomes that take; voice.wav and timings.json again
       forge-media-gen voice phrases <folder> [offset]         # the spans of speech, to align the video
       forge-media-gen voice disclosure <caption.txt>          # the caption says the voice is AI (ai_disclosure)
       forge-media-gen voice show                              # the voice and its Providers, without the keys
       forge-media-gen voice guide                             # the Script Guide in use
       forge-media-gen key set <VARIABLE> <kind>   # the key on standard input saved in the credential store (kind: images, speech or transcription)
       forge-media-gen key delete <VARIABLE> <kind>  # that key removed from the credential store
The keys come from the credential store (service social-forge-media-gen), else from the environment and the .env files of the project.
codex and agy come from FORGE_CODEX and FORGE_AGY, else from the login shell's PATH, else from the usual install folders.`

const HELP = ['--help', '-h']
export const COMMANDS = ['illustration', 'image', 'presenter-track', 'voice', 'key']
const VOICE = ['lines', 'take', 'pick', 'phrases', 'disclosure', 'show', 'guide']
/** The older command names ReelForge still takes. */
const ALIASES: Record<string, string> = { illustrazione: 'illustration', immagine: 'image' }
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
export async function main(argv: string[], io: Io, place: Place = { cwd: process.cwd() }): Promise<number> {
  try {
    const printed = await run(argv, place, io)
    if (printed !== null) io.stdout(printed)
    return 0
  } catch (error) {
    if (error instanceof Exit) {
      if (error.text) io.stderr(error.text + '\n')
      return error.code
    }
    if (error instanceof MediaGenError || error instanceof ConfigError || error instanceof MediaError) {
      io.stderr(error.message + '\n')
      return 1
    }
    throw error
  }
}

const usage = (): Exit => new Exit(2, USAGE)

async function run(argv: string[], place: Place, io: Io): Promise<string | null> {
  const cwd = pypath.resolve(place.cwd, '/')
  if (argv.slice(0, 2).some((arg) => HELP.includes(arg))) {
    const command = ALIASES[argv[0]!] ?? argv[0]!
    if (HELP.includes(command) || COMMANDS.includes(command)) return USAGE + '\n'
    throw usage()
  }
  // The keys need no project: they live in the credential store of the system.
  if (argv[0] === 'key') return (await keyCommand(argv.slice(1), place)) + '\n'
  const warn = (line: string): void => io.stderr(line + '\n')
  const [project, pack] = ready(cwd, warn)
  // The engine options: the trial post (--example) and the chosen content folder.
  const example = argv.some((arg) => EXAMPLE.includes(arg))
  let content = example ? project.examples : project.content
  // A relative --content names the files as it is given, as ReelForge prints them.
  let shown = (path: string): string => path
  for (const arg of argv.filter((arg) => FOLDERS.some((prefix) => arg.startsWith(prefix)))) {
    if (!arg.startsWith('--content=')) continue
    const given = arg.slice('--content='.length)
    const resolved = pypath.resolve(given, cwd)
    content = resolved
    shown = pypath.isAbsolute(given) ? (path) => path : (path) => pypath.join(given, pypath.relativeTo(path, resolved) ?? path)
  }
  let args = argv.filter((arg) => !EXAMPLE.includes(arg) && !FOLDERS.some((prefix) => arg.startsWith(prefix)))
  if (args.length) args = [ALIASES[args[0]!] ?? args[0]!, ...args.slice(1)]
  let provider: string | null = null
  const given = args.filter((arg) => arg.startsWith(PROVIDER))
  if (args.length && COMMANDS.includes(args[0]!) && given.length) {
    if (!DRAWING.includes(args[0]!)) throw new MediaGenError(`${PROVIDER}<name> is only for the commands that draw images: ${DRAWING.join(', ')}`)
    if (given.length > 1) throw new MediaGenError(`${PROVIDER}<name> is given twice: give it once`)
    provider = given[0]!.slice(PROVIDER.length)
    args = args.filter((arg) => arg !== given[0])
  }
  const context = (place.context ?? systemContext)((line) => io.stdout(line + '\n'))
  const drawing: Drawing = { config: project, pack, cwd, context }
  const [command, ...rest] = args
  if (command === 'presenter-track' && rest.length === 1) return shown(presenterTrack(project, pack, rest[0]!, content)) + '\n'
  if (command === 'illustration' && rest.length === 2) return (await illustration(rest[0]!, rest[1]!, drawing, null, provider)) + '\n'
  if (command === 'image' && rest.length >= 3 && KINDS.includes(rest[0]!)) {
    const [kind, name, prompt, ...references] = rest as [string, string, string, ...string[]]
    let text: string
    try {
      text = readFileSync(pypath.resolve(prompt, cwd), 'utf8')
    } catch (error) {
      throw new MediaGenError(py.oserror(error, prompt))
    }
    const target = pypath.join(drafts(pack), folderOf(kind))
    return (await generate(text, references, name!, target, drawing, provider)) + '\n'
  }
  if (command === 'voice') return voiceCommand(rest, project, pack, { cwd, context })
  throw usage()
}

/** `key set` and `key delete`. The key comes only from standard input, never from the command
 * line (where the shell history and the process list would keep it), and is never printed. */
async function keyCommand(args: string[], place: Place): Promise<string> {
  const [command, variable, kind, ...rest] = args
  if ((command !== 'set' && command !== 'delete') || variable === undefined || kind === undefined || rest.length) throw usage()
  const open = place.keyStore ?? (() => openKeyring())
  if (command === 'delete') return deleteKey(variable, kind, open)
  return setKey(variable, kind, await (place.stdin ?? readStdin)(), open)
}

/** Standard input to its end. A terminal is refused: it would show the key as it is typed. */
async function readStdin(): Promise<string> {
  if (process.stdin.isTTY) throw new MediaGenError('pass the key on standard input, not typed in the terminal: for example `pbpaste | forge-media-gen key set …`')
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

/** The voice commands, with the voice of the project read first. */
async function voiceCommand(args: string[], project: Config, pack: Brand, place: voice.Run): Promise<string | null> {
  const [command, ...rest] = args
  const fits: Record<string, (count: number) => boolean> = {
    lines: (n) => n === 2,
    take: (n) => n >= 2,
    pick: (n) => n === 3,
    phrases: (n) => n === 1 || n === 2,
    disclosure: (n) => n === 1,
    show: (n) => n === 0,
    guide: (n) => n === 0,
  }
  if (command === undefined || !VOICE.includes(command) || !fits[command]!(rest.length)) throw usage()
  const found = loadVoice(describeProject(project, pack))
  switch (command) {
    case 'lines':
      await voice.lines(found, rest[0]!, rest[1]!, place)
      return null
    case 'take':
      await voice.take(found, rest[0]!, rest[1]!, rest.slice(2), place)
      return null
    case 'pick':
      await voice.pick(found, rest[0]!, rest[1]!, rest[2]!, place)
      return null
    case 'phrases':
      await voice.phrases(found, rest[0]!, rest[1] ?? '0', place)
      return null
    case 'disclosure':
      voice.disclosure(found, rest[0]!, place)
      return null
    case 'show':
      voice.show(found, place)
      return null
    default:
      return voice.guide(found, place)
  }
}

/** Reads reelforge.toml and the brand pack before any command: without them, or with a missing
 * field, the command stops with one line. */
function ready(cwd: string, warn: (line: string) => void): [Config, Brand] {
  try {
    const project = projectConfig.load(cwd)
    return [project, brand.load(project.brand, project.root, warn)]
  } catch (error) {
    if (error instanceof ConfigError) throw new Exit(1, error.message)
    throw error
  }
}
