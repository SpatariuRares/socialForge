import { existsSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { check, clock, momentLines } from './check.ts'
import { DirectorError, findDirector, type TakeDirector } from './director/director.ts'
import type { ModelPaths, Progress } from './engine/models.ts'
import { type Engine, engine as speech, sharedModels } from './listening.ts'
import { screenParts } from './screen.ts'
import { Problem, reason } from './problem.ts'
import { startServer } from './server/server.ts'
import { AGENT_NAMES, type AgentSetting, createKnownWords, knownWordsFile, readSettings, saveSettings } from './settings.ts'
import { decode } from './store/decode.ts'
import { alignSession, listDrafts } from './store/index.ts'
import { SAMPLE_RATE } from './types.ts'

export interface Io {
  stdout: (text: string) => void
  stderr: (text: string) => void
  /** Opens an address in the default browser. */
  open: (url: string) => void
  /** Resolves when the author stops the prompter. */
  stopped: () => Promise<void>
}

const PORT = 4330

const RUN = 'npm run prompter --'

const USAGE = `Usage, from the root of the repository:
  ${RUN} [--content=<folder>] [--project=<folder>] [--agent=claude|codex|agy|off] [--port=<n>] [--no-open]
      Opens the screen that listens while you record. --content and --agent are remembered.
  ${RUN} check <recording> [--json]
      Listens to a recording and prints its moments. Writes nothing.
  ${RUN} align <post folder> <clip> [--session=<id>]
      Writes the times of one of the phone's clips in the post's bloopers.json.
`

/** The command line is not one of ours. */
class UsageError extends Error {}

/** Runs the command line with `argv` (without node and the script) and returns its exit code. */
export async function main(argv: string[], io: Io, engine: Engine = speech): Promise<number> {
  if (argv.some((arg) => arg === '--help' || arg === '-h')) {
    io.stdout(USAGE)
    return 0
  }
  const [command, ...rest] = argv
  try {
    if (command === 'check') return await runCheck(rest, io, engine)
    if (command === 'align') return await runAlign(rest, io)
    return await runScreen(argv, io, engine)
  } catch (error) {
    if (error instanceof UsageError) {
      io.stderr(`${error.message}\n${USAGE}`)
      return 2
    }
    if (error instanceof Problem) {
      io.stderr(`${error.message}\n`)
      return 1
    }
    throw error
  }
}

interface Args {
  positional: string[]
  options: Map<string, string>
  flags: Set<string>
}

/** `allowed`: `--name=` takes a value, `--name` does not. */
function read(argv: string[], allowed: string[]): Args {
  const args: Args = { positional: [], options: new Map(), flags: new Set() }
  for (const arg of argv) {
    if (!arg.startsWith('-')) {
      args.positional.push(arg)
      continue
    }
    const equals = arg.indexOf('=')
    const name = equals < 0 ? arg : arg.slice(0, equals + 1)
    if (!allowed.includes(name)) throw new UsageError(allowed.includes(`${name}=`) ? `${name} needs a value: ${name}=<value>` : `unknown option ${arg}`)
    if (equals < 0) args.flags.add(name)
    else if (equals === arg.length - 1) throw new UsageError(`${name.slice(0, -1)} needs a value`)
    else args.options.set(name.slice(2, -1), arg.slice(equals + 1))
  }
  return args
}

/** npm runs the package in its own folder: INIT_CWD is where the author is. No shell expands the ~ of `--content=~/page`. */
function pathOf(path: string): string {
  return resolve(process.env.INIT_CWD || process.cwd(), path.replace(/^~(?=$|[/\\])/, () => homedir()))
}

const isFolder = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false

function folderOf(path: string, what: string): string {
  const folder = pathOf(path)
  if (!isFolder(folder)) throw new Problem(`no ${what} folder at ${folder}`)
  return folder
}

function agentOf(name: string): AgentSetting {
  if (name === 'off') return null
  const agent = AGENT_NAMES.find((one) => one === name)
  if (!agent) throw new UsageError(`--agent is ${AGENT_NAMES.join(', ')} or off, not ${name}`)
  return agent
}

function portOf(text: string | undefined): number {
  if (text === undefined) return PORT
  const port = Number(text)
  if (!/^\d+$/.test(text) || port > 65_535) throw new UsageError(`--port is a number from 0 to 65535, not ${text}`)
  return port
}

function supported(engine: Engine): void {
  if (engine.unsupported) throw new Problem(engine.unsupported)
}

async function runScreen(argv: string[], io: Io, engine: Engine): Promise<number> {
  const { positional, options, flags } = read(argv, ['--content=', '--project=', '--agent=', '--port=', '--no-open'])
  if (positional.length) throw new UsageError(`unknown command ${positional[0]}`)
  supported(engine)
  const given = { content: options.get('content'), project: options.get('project'), agent: options.get('agent') }
  const port = portOf(options.get('port'))
  const last = readSettings()
  const settings = {
    content: given.content === undefined ? last.content : folderOf(given.content, 'content'),
    agent: given.agent === undefined ? last.agent : agentOf(given.agent),
  }
  const folder = given.project === undefined ? null : folderOf(given.project, 'project')
  saveSettings(settings)
  createKnownWords()

  // The last folder may be on a disk that is not connected today.
  const content = settings.content && isFolder(settings.content) ? settings.content : null
  const parent = content && dirname(content)
  const project = folder ?? (parent && existsSync(join(parent, 'reelforge.toml')) ? parent : null)
  const found = content && listDrafts(content, project)
  const director = await directorOf(settings.agent, io)
  const models = sharedModels(engine)
  const closing = new AbortController()
  const { url, close } = await startServer(screenParts({
    content, project, director, pace: last.pace, engine, models, closing: closing.signal, report: (message) => io.stderr(`${message}\n`),
  }), { port }).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
    throw new Problem(`port ${port} is taken: the prompter may be open already at http://127.0.0.1:${port}. Another one needs --port=<n>`)
  })

  const missing = settings.content && !content ? `the last one, ${settings.content}, is not there now` : 'none'
  io.stdout([
    `Prompter at ${url} (Ctrl+C closes it)`,
    `  content      ${found ? `${content} (${found.drafts.length ? `drafts: ${found.drafts.length}` : `no draft in ${found.folder}: a draft is a folder with a copy.json`})` : `${missing}: only a trial, nothing is saved. Give it with --content=<folder>`}`,
    `  project      ${project ?? 'none'}`,
    `  director     ${director ? `${director.agent}: when you turn it on, the text of the take, the draft and the project's rules go to its service; the audio never` : 'off'}`,
    `  known words  ${knownWordsFile()}`,
    '',
  ].join('\n'))
  if (!flags.has('--no-open')) io.open(url)

  const stopped = io.stopped()
  // Not awaited: the page is already usable, and a take waits for them by itself.
  models(tellDownload(io.stdout)).then(
    () => io.stdout('The models are ready.\n'),
    (error) => io.stderr(`${reason(error)}\nThe next take tries again.\n`),
  )
  await stopped
  io.stdout('Closing…\n')
  closing.abort()
  await close()
  return 0
}

/** Without its agent the prompter still listens. */
async function directorOf(agent: AgentSetting, io: Io): Promise<TakeDirector | null> {
  try {
    return await findDirector({ agent })
  } catch (error) {
    if (!(error instanceof DirectorError)) throw error
    io.stderr(`${Array.isArray(agent) ? agent[0] : agent} is not on this computer: the director stays off. Install it, or choose another one with --agent=\n`)
    return null
  }
}

/** A line at the start and at every tenth. */
function tellDownload(say: (text: string) => void): Progress {
  let told = -1
  return (_, done, total) => {
    const tenth = Math.floor((10 * done) / total)
    if (tenth === told) return
    if (told < 0) say(`Downloading the models, only this once: ${(total / 1e9).toFixed(2)} GB\n`)
    told = tenth
    say(`  ${tenth * 10}%\n`)
  }
}

async function runCheck(argv: string[], io: Io, engine: Engine): Promise<number> {
  const { positional: [recording, ...others], flags } = read(argv, ['--json'])
  if (!recording || others.length) throw new UsageError('check takes one recording')
  supported(engine)
  const file = pathOf(recording)
  if (!existsSync(file)) throw new Problem(`no recording at ${file}`)
  const sound = await decode(file, SAMPLE_RATE)
  const seconds = sound.length / SAMPLE_RATE

  let failed = false
  const complain = (message: string) => {
    failed = true
    io.stderr(`${message}\n`)
  }
  let models: ModelPaths
  try {
    models = await engine.models(tellDownload(io.stderr))
  } catch (error) {
    throw new Problem(reason(error))
  }
  io.stderr(`Listening to ${basename(file)} (${clock(seconds)})…\n`)
  const moments = await check(sound, engine, models, complain).catch((error) => {
    throw new Problem(reason(error))
  })
  if (flags.has('--json')) io.stdout(`${JSON.stringify({ recording: basename(file), seconds: Math.round(seconds * 100) / 100, moments }, null, 2)}\n`)
  else io.stdout([...momentLines(moments), `Moments: ${moments.length}`, ''].join('\n'))
  return failed ? 1 : 0
}

async function runAlign(argv: string[], io: Io): Promise<number> {
  const { positional: [post, clip, ...others], options } = read(argv, ['--session='])
  if (!post || !clip || others.length) throw new UsageError('align takes the post folder and the clip')
  const folder = folderOf(post, 'post')
  const found = await alignSession(folder, pathOf(clip), { session: options.get('session') })
  const { session, offset, confidence, others: more } = found
  const start = offset < 0 ? `starts ${(-offset).toFixed(2)} s after the session` : `starts ${offset.toFixed(2)} s before the session`
  io.stdout(`${found.clip} ${start} ${session} (confidence ${confidence.toFixed(2)}): its times are in ${join(folder, 'bloopers.json')}\n`)
  if (more.length) io.stdout(`It holds other sessions too. Align each with --session=: ${more.join(', ')}\n`)
  return 0
}
