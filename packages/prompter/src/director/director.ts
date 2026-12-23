/** The director: when a take ends, an agent of the author's choice reads it and says what to keep,
 * what to say again and what to decide. It proposes: the author's spoken notes win. */

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import type { Director, DirectorNote, Moment } from '../../../../contracts/bloopers/bloopers.ts'
import type { Heard } from '../types.ts'
import { AGENTS, customAgent, type Agent, type AgentName } from './agents.ts'
import { MOST_NOTES, readAnswer, type AgentNote } from './answer.ts'
import { DirectorError } from './error.ts'
import { findProgram, thisMachine, type Machine } from './find.ts'
import { spans, verdicts } from './phrases.ts'
import { writeRequest } from './request.ts'
import { run, type Ran, type RunOptions } from './run.ts'

export { DirectorError } from './error.ts'

export interface DirectorSettings {
  /** Null: off. A list is the author's own command, with absolute paths: it runs in an empty folder,
   * reads the request on its standard input and prints the answer. */
  agent: AgentName | string[] | null
  /** Milliseconds the agent has to answer. */
  timeout?: number
}

/** A finished take, as the director reads it. */
export interface Take {
  phrases: Heard[]
  moments: Moment[]
  /** Absolute path of the post folder. */
  draft: string | null
  /** Absolute path of the project the post belongs to. */
  project: string | null
}

export interface TakeDirector {
  agent: string
  /** Rejects only with a DirectorError. */
  direct(take: Take): Promise<Director>
}

const TIMEOUT = 90_000

const LOGGED_OUT =
  /not logged in|not signed in|log ?in expired|please (run )?\/?log ?in|authentication (is )?(required|failed)|authentication_error|failed to authenticate|unauthorized|\b401\b|invalid api key|oauth (token|session)|token (has )?expired/i
const QUOTA = /quota|resource_exhausted|rate.?limit|usage limit|hit your .{0,40}limit|credit balance|too many requests|\b429\b/i

/** The director of the settings; null when it is off. Rejects with a DirectorError when the agent
 * is unknown or is not on this computer: another one is never picked in its place. */
export async function findDirector(settings: DirectorSettings, machine: Machine = thisMachine()): Promise<TakeDirector | null> {
  if (settings.agent === null) return null
  const agent = chosen(settings.agent)
  const program = await findProgram(agent.program, machine)
  if (!program) throw new DirectorError(`${agent.title} non si trova su questo computer: installalo o scegli un altro regista.`)
  return { agent: agent.id, direct: (take) => direct(agent, program, take, settings.timeout ?? TIMEOUT, machine.env) }
}

function chosen(agent: AgentName | string[]): Agent {
  if (Array.isArray(agent)) {
    const [program, ...args] = agent
    if (!program) throw new DirectorError('Il comando del regista è vuoto.')
    return customAgent([program, ...args])
  }
  if (!Object.hasOwn(AGENTS, agent)) throw new DirectorError(`Il regista «${agent}» non esiste: scegli claude, codex, agy o un tuo comando.`)
  return AGENTS[agent]
}

async function direct(agent: Agent, program: string, take: Take, timeout: number, env: NodeJS.ProcessEnv): Promise<Director> {
  try {
    const notes = take.phrases.length ? await ask(agent, program, take, timeout, env) : []
    return { agent: agent.id, at: withOffset(new Date()), notes }
  } catch (error) {
    if (error instanceof DirectorError) throw error
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new DirectorError(`${agent.title} non si trova più su questo computer.`)
    throw new DirectorError(`Il regista non è partito: ${oneLine((error as Error).message)}`)
  }
}

async function ask(agent: Agent, program: string, take: Take, timeout: number, env: NodeJS.ProcessEnv): Promise<DirectorNote[]> {
  const request = writeRequest(take)
  // Empty, so an agent that looked around would find nothing of the project.
  const cwd = await mkdtemp(join(tmpdir(), 'prompter-director-'))
  try {
    const until = performance.now() + timeout
    const options: Omit<RunOptions, 'input' | 'timeout'> = { cwd, env: environment(agent, program, env), stopOn: agent.waitsForLogin }
    const start = (args: string[], input: string) => run([program, ...args], { ...options, input, timeout: until - performance.now() })
    const late = new DirectorError(`${agent.title} non ha risposto in ${Math.round(timeout / 1000)} secondi.`)
    if (agent.loginCheck) {
      const checked = await start(agent.loginCheck, '')
      if (checked.late) throw late
      if (checked.code !== 0) throw loggedOut(agent)
    }
    const ran = await start(agent.args, agent.input?.(request) ?? request)
    if (ran.late) throw late
    return toNotes(understood(agent, ran, request), take)
  } finally {
    await rm(cwd, { recursive: true, force: true }).catch(() => {})
  }
}

/** The account the agent is logged in to, and never a key billed for each request. The folder of
 * the program is on the PATH because `node`, which some of them need, is often beside it. */
function environment(agent: Agent, program: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const kept = Object.fromEntries(Object.entries(env).filter(([key]) => !agent.keys.includes(key)))
  return { ...kept, PATH: [env.PATH, dirname(program)].filter(Boolean).join(delimiter) }
}

const loggedOut = (agent: Agent) => new DirectorError(`${agent.title} non è collegato a un account: ${agent.login}.`)

function understood(agent: Agent, ran: Ran, request: string): AgentNote[] {
  const answer = readAnswer(ran.stdout)
  if (ran.code === 0 && 'notes' in answer) return answer.notes
  // An agent may print the request again on its standard error, and a take can be about quotas.
  const complaints = ran.stderr.split('\n').filter((line) => line.trim() && !request.includes(line.trim()))
  const words = ['failed' in answer ? answer.failed : '', ...complaints].filter(Boolean).join('\n')
  if (LOGGED_OUT.test(words)) throw loggedOut(agent)
  if (QUOTA.test(words)) throw new DirectorError(`${agent.title} ha finito la quota disponibile: riprova più tardi.`)
  if (ran.code === 0) throw new DirectorError(`${agent.title} ha risposto in una forma che non si può leggere.`)
  const last = oneLine(words.trim().split('\n').at(-1)!)
  throw new DirectorError(`${agent.title} si è fermato con un errore${last ? `: ${last}` : '.'}`)
}

function toNotes(notes: AgentNote[], { phrases, moments }: Take): DirectorNote[] {
  const said = verdicts(phrases, moments)
  const against = ({ kind, phrases }: AgentNote) =>
    phrases.some((number) => {
      const verdict = said.get(number)
      return verdict === 'drop' ? kind === 'keep' : verdict === 'keep' && (kind === 'redo' || kind === 'blooper')
    })
  return notes
    .filter((note) => note.phrases.every((number) => phrases[number - 1]) && !against(note))
    .slice(0, MOST_NOTES)
    .flatMap(({ kind, phrases: numbers, text }) => spans(phrases, numbers).map((session) => ({ kind, session, clip: null, text })))
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 160)

/** ISO 8601 with the offset of this computer. */
function withOffset(date: Date): string {
  const minutes = -date.getTimezoneOffset()
  const two = (value: number) => String(Math.floor(value)).padStart(2, '0')
  const local = new Date(date.getTime() + minutes * 60_000).toISOString().slice(0, 19)
  return `${local}${minutes < 0 ? '-' : '+'}${two(Math.abs(minutes) / 60)}:${two(Math.abs(minutes) % 60)}`
}
