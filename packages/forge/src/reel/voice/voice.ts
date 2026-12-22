/**
 * The presenter's voice for a reel (ReelForge's skills/voice/scripts/voice.py): the project's
 * Speech Provider with the voice of the brand pack (speech-settings.ts), checked with the
 * project's Transcription Provider. `forge-media-gen voice <command>`:
 *
 *     lines <script.json> <folder>      one block per line of the script, with its pause after;
 *                                       writes line-N.wav, voice.wav, voice.mp3, timings.json
 *     take <folder> "<text>" [seeds…]   variants of one sentence in <folder>/takes/
 *     pick <folder> <n> <take.mp3>      block n becomes that take, the voice assembled again
 *     phrases <folder> [offset]         the spans of speech (silencedetect)
 *     disclosure <caption.txt>          the caption says the voice is AI (ai_disclosure)
 *     show                              the voice and its Providers, without the keys
 *     guide                             the Script Guide in use
 *
 * script.json: {"tags": [...], "pauses": [...]}.
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { py, pyjson, pypath } from '../../project/index.ts'
import { fixed, repr, round } from '../../util/pyformat.ts'
import type { Context } from '../../images/context.ts'
import { MediaGenError } from '../../images/errors.ts'
import { ratio } from './difflib.ts'
import { strHash } from './pyhash.ts'
import { spoken, speech, timedWords, transcribe, Unavailable } from './speech-providers.ts'
import type { Voice } from './speech-settings.ts'

/** Where a command runs: the folder its relative paths start from, and its context. */
export interface Run {
  cwd: string
  context: Context
}

const at = (run: Run, path: string): string => pypath.resolve(path, run.cwd)

/** The words of a text, lowercase and without accents, with the spellings of `same` made one. */
export function words(text: string, same: Map<string, string> = new Map()): string[] {
  let plain = text.toLowerCase().normalize('NFD').replace(/\p{Mn}/gu, '')
  for (const [variant, word] of same) plain = plain.replaceAll(variant.toLowerCase(), word.toLowerCase())
  return plain.split(/[^a-z0-9-]+/).filter(Boolean)
}

/** How much of the said text the Transcription Provider heard, from 0 to 1. */
export function score(voice: Voice, got: string, text: string): number {
  const same = voice.check.same
  return ratio(words(got, same), words(spoken(text), same))
}

async function ffmpeg(run: Run, ...args: string[]): Promise<void> {
  await run.context.ffmpeg(['ffmpeg', '-v', 'error', '-y', ...args])
}

async function seconds(run: Run, path: string): Promise<number> {
  const done = await run.context.ffmpeg(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path])
  const said = py.strip(done.stdout.toString())
  const value = Number(said)
  if (!said || Number.isNaN(value)) throw new MediaGenError(`${path}: ffprobe gives no duration`)
  return value
}

/** What the Transcription Provider hears in a take, padded with half a second of silence at the
 * edges; null if it does not answer or the check is skipped. */
async function heard(voice: Voice, path: string, run: Run): Promise<string | null> {
  const name = pypath.name(path)
  const stem = name.includes('.') && name.lastIndexOf('.') > 0 ? name.slice(0, name.lastIndexOf('.')) : name
  const padded = pypath.join(pypath.parent(path), `${stem}-pad.wav`)
  await ffmpeg(run, '-i', path, '-af', 'adelay=500:all=1,apad=pad_dur=0.5', padded)
  try {
    return await transcribe(voice, padded, run.context)
  } catch (error) {
    if (error instanceof Unavailable) {
      run.context.print(`Transcription Provider unavailable (${error.message}): no check`)
      return null
    }
    throw error
  } finally {
    rmSync(padded, { force: true })
  }
}

/** Removes the silence at the edges and adds the pause after. */
async function trim(run: Run, source: string, target: string, pause: py.Py): Promise<void> {
  const edge = 'silenceremove=start_periods=1:start_threshold=-45dB'
  await ffmpeg(run, '-i', source, '-af', `${edge},areverse,${edge},areverse,apad=pad_dur=${py.str(pause)}`, '-ar', '44100', '-ac', '1', target)
}

interface Script {
  tags: py.Py[]
  pauses: py.Py[]
}

function scriptOf(path: string): Script {
  let text: string
  try {
    text = readFileSync(path, 'utf8')
  } catch (error) {
    throw new MediaGenError(py.oserror(error, path))
  }
  let data: py.Py
  try {
    data = pyjson.loads(text)
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new MediaGenError(`${path}: not JSON (${error.message})`)
    throw error
  }
  const tags = py.isDict(data) ? data.get('tags') : undefined
  const pauses = py.isDict(data) ? data.get('pauses') : undefined
  if (!py.isList(tags) || !py.isList(pauses)) throw new MediaGenError(`${path}: not a script: {"tags": [...], "pauses": [...]}`)
  if (tags.length !== pauses.length) throw new MediaGenError(`${path}: ${tags.length} tags and ${pauses.length} pauses: one pause per block`)
  return { tags, pauses }
}

const number = (value: py.Py, where: string): number => {
  if (typeof value === 'number') return value
  if (typeof value === 'bigint') return Number(value)
  throw new MediaGenError(`${where}: a pause is a number of seconds, not ${py.repr(value)}`)
}

interface Block {
  n: bigint
  text: string
  start: number
  end: number
  words?: Array<{ word: string; start: number; end: number }>
}

/** voice.wav, voice.mp3 and timings.json from the line-N.wav blocks (already cut). */
async function assemble(voice: Voice, folder: string, script: Script, run: Run, where: string): Promise<void> {
  const names = voice.names
  const times: Block[] = []
  const parts: string[] = []
  let now = 0.0
  for (let i = 0; i < script.tags.length; i++) {
    const n = i + 1
    const pause = number(script.pauses[i]!, where)
    const file = at(run, pypath.join(folder, `${names.line}-${n}.wav`))
    let part = file
    try {
      part = realpathSync(file)
    } catch {
      // Path.resolve() keeps a missing file as it is.
    }
    const talk = (await seconds(run, part)) - pause
    times.push({ n: BigInt(n), text: spoken(py.str(script.tags[i])), start: round(now, 3), end: round(now + talk, 3) })
    parts.push(part)
    now += talk + pause
  }
  const listing = at(run, pypath.join(folder, 'lines.txt'))
  writeFileSync(listing, parts.map((part) => `file '${part}'\n`).join(''))
  const wav = at(run, pypath.join(folder, `${names.voice}.wav`))
  const mp3 = at(run, pypath.join(folder, `${names.voice}.mp3`))
  await ffmpeg(run, '-f', 'concat', '-safe', '0', '-i', listing, '-af', 'loudnorm=I=-16:TP=-1.5', '-ar', '44100', '-ac', '1', wav)
  await ffmpeg(run, '-i', wav, '-c:a', 'libmp3lame', '-q:a', '2', mp3)
  rmSync(listing)
  timed(times, await timedWords(voice, wav, run.context))
  writeFileSync(at(run, pypath.join(folder, names.timings!)), py.dumps(times as unknown as py.Json, 1))
  run.context.print(`${pypath.name(wav)} ${repr(round(now, 2))} s, ${names.timings}`)
}

/** The optional word timings of the blocks: each timed word goes to the block it starts in. */
export function timed(times: Block[], found: Array<{ word: string; start: number; end: number }> | null): void {
  if (!found || !found.length) return
  times.forEach((block, i) => {
    const after = i + 1 < times.length ? times[i + 1]!.start : null
    block.words = found.filter((word) => (i === 0 || word.start >= block.start) && (after === null || word.start < after))
  })
}

export async function lines(voice: Voice, scriptPath: string, folder: string, run: Run): Promise<void> {
  const script = scriptOf(at(run, scriptPath))
  const names = voice.names
  const takes = pypath.join(folder, names.takes!)
  mkdirSync(at(run, takes), { recursive: true })
  for (let i = 0; i < script.tags.length; i++) {
    const n = i + 1
    const text = py.str(script.tags[i])
    const line = pypath.join(folder, `${names.line}-${n}.wav`)
    if (existsSync(at(run, line))) {
      run.context.print(`${n} already done: ${pypath.name(line)} (to redo it, remove it or use pick)`)
      continue
    }
    let best: string | null = null
    let bestScore = -1.0
    for (const seed of voice.seeds) {
      const raw = at(run, pypath.join(takes, `${names.line}-${n}-${seedText(seed)}.mp3`))
      writeFileSync(raw, await speech(voice, text, seed, run.context))
      const got = await heard(voice, raw, run)
      if (got === null) {
        best = best ?? raw
        break
      }
      const value = score(voice, got, text)
      const verdict = value >= voice.passRatio ? 'OK' : 'NO'
      run.context.print(`${n} seed ${seedText(seed)} ${fixed(value, 2)} ${verdict}: ${got}`)
      if (value > bestScore) {
        best = raw
        bestScore = value
      }
      if (value >= voice.passRatio) break
    }
    await trim(run, best!, at(run, line), script.pauses[i]!)
  }
  await assemble(voice, folder, script, run, scriptPath)
}

/** str() of a seed: an int, or True / False. */
const seedText = (seed: bigint | boolean): string => (typeof seed === 'boolean' ? (seed ? 'True' : 'False') : seed.toString())

/** int(text) of Python, for the seeds of the command line. */
function integer(text: string): bigint {
  const plain = py.strip(text)
  if (!/^[+-]?\d+(_\d+)*$/.test(plain)) throw new MediaGenError(`invalid literal for int() with base 10: ${py.reprString(text)}`)
  return BigInt(plain.replaceAll('_', ''))
}

export async function take(voice: Voice, folder: string, text: string, seeds: string[], run: Run): Promise<void> {
  const out = pypath.join(folder, voice.names.takes!)
  mkdirSync(at(run, out), { recursive: true })
  const chosen = seeds.length ? seeds.map(integer) : [42n, 5n, 13n]
  let hash = strHash(text)
  if (hash < 0n) hash = -hash
  for (const seed of chosen) {
    const raw = pypath.join(out, `${voice.names.trial}-${hash % 10000n}-${seed}.mp3`)
    writeFileSync(at(run, raw), await speech(voice, text, seed, run.context))
    const got = await heard(voice, at(run, raw), run)
    run.context.print(`${seed} ${raw} | ${got === null ? 'not checked' : got}`)
  }
}

export async function pick(voice: Voice, folder: string, n: string, audio: string, run: Run): Promise<void> {
  const where = pypath.join(folder, voice.names.script!)
  const script = scriptOf(at(run, where))
  const index = Number(integer(n)) - 1
  const pause = script.pauses[index < 0 ? script.pauses.length + index : index]
  if (pause === undefined) throw new MediaGenError(`${where}: no block ${n}, the script has ${script.pauses.length}`)
  await trim(run, at(run, audio), at(run, pypath.join(folder, `${voice.names.line}-${n}.wav`)), pause)
  await assemble(voice, folder, script, run, where)
}

/** float(text) of Python, for the offset of phrases. */
function float(text: string): number {
  const plain = py.strip(text).replaceAll('_', '')
  const value = Number(plain)
  if (!plain || Number.isNaN(value) || /^[+-]?0[xob]/i.test(plain)) throw new MediaGenError(`could not convert string to float: ${py.reprString(text)}`)
  return value
}

/** The spans of speech of the assembled voice (pauses over 0.1 s at −35 dB), moved by offset. */
export async function phrases(voice: Voice, folder: string, offset: string, run: Run): Promise<void> {
  const o = float(offset)
  const wav = at(run, pypath.join(folder, `${voice.names.voice}.wav`))
  let log = ''
  try {
    log = (await run.context.ffmpeg(['ffmpeg', '-i', wav, '-af', 'silencedetect=noise=-35dB:d=0.1', '-f', 'null', '-'])).stderr.toString()
  } catch {
    // ReelForge reads the log of a failed run too: it has no silences, and ffprobe says why.
  }
  const cuts = [...log.matchAll(/silence_(?:start|end): ([0-9.]+)/g)].map((match) => float(match[1]!))
  const edges = [0.0, ...cuts, await seconds(run, wav)]
  for (let i = 0; i + 1 < edges.length; i += 2) {
    run.context.print(`${fixed(edges[i]! + o, 2).padStart(6)} – ${fixed(edges[i + 1]! + o, 2).padStart(6)}`)
  }
}

/** Stops if the caption does not say that the voice is AI; without ai_disclosure, nothing to
 * check. */
export function disclosure(voice: Voice, caption: string, run: Run): void {
  if (voice.aiDisclosure === null) {
    run.context.print(`${caption}: no ai_disclosure in the voice settings, no disclosure to check`)
    return
  }
  let text: string
  try {
    text = readFileSync(at(run, caption), 'utf8')
  } catch (error) {
    throw new MediaGenError(py.oserror(error, caption))
  }
  if (!text.includes(voice.aiDisclosure)) throw new MediaGenError(`${caption}: the caption must say «${voice.aiDisclosure}» (ai_disclosure)`)
  run.context.print(`${caption}: says the voice is AI`)
}

/** The settings of a Provider on one line, with only the name of the variable of its key. */
function shown(settings: Record<string, string | null>): string {
  const entries = Object.entries(settings).filter(([name]) => name !== 'key_env')
  const key = settings.key_env
  return entries.map(([name, value]) => `${name} = ${value ?? 'None'}`).join(', ') + (key ? `, key $${key}` : ', no key')
}

/** The voice of the project: the settings, never the keys (only their variable names). */
export function show(voice: Voice, run: Run): void {
  const print = run.context.print
  print(`voice: ${voice.name}, language ${voice.language}`)
  print(`provider: ${voice.speech.name}, ${shown(voice.speechSettings)}`)
  print(`settings: ${voice.file}`)
  if (voice.synthetic !== undefined) print(`synthetic: ${py.str(voice.synthetic).toLowerCase()}`)
  if (voice.aiDisclosure !== null) print(`captions say: ${voice.aiDisclosure}`)
  print(`seeds ${py.repr(voice.seeds)}, pass at ${repr(voice.passRatio)}`)
  const check = voice.check
  const name = check.transcription.name
  print(check.settings.url ? `transcription: ${name}, ${shown(check.settings)}` : `transcription: ${name}, no url in [check.${name}]: the check is skipped`)
  print('files: ' + Object.entries(voice.names).map(([key, value]) => `${key} = ${value}`).join(', '))
}

/** The Script Guide in use, its path and its content. */
export function guide(voice: Voice, run: Run): string {
  run.context.print(`guide: ${voice.guide.path}`)
  return readFileSync(voice.guide.path, 'utf8')
}
