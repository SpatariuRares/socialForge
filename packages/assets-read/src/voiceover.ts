/**
 * The Voiceover of a post, as the voice commands write it in the voices folder of the post
 * (ReelForge's voiceover.py): voice.wav, the whole spoken audio, and timings.json, where each
 * block of the script starts and ends. One script block is one scene of the reel. A post without
 * the two files has no voiceover. Next to them, the presenter track lip syncs the talking poses
 * (presenter-track.ts).
 */

import { readFileSync } from 'node:fs'
import { paths, py, pyjson, pypath, toml, type Brand, type Config } from '@social-forge/project'
import { general, round } from '@social-forge/pyformat'
import { AssetsReadError } from './errors.ts'
import { read as readWav, WaveError } from './wav.ts'

/** The voices folder of a post, and the brand pack's settings of the voice ([knowledge]), whose
 * `[files]` may rename the two files. */
export const FOLDER = 'voices'
export const KEY = 'speech_voice'

/** The names of the two files of a voiceover in the voices folder. */
export interface FileNames {
  wav: string
  timings: string
}

export const DEFAULT_NAMES: FileNames = { wav: 'voice.wav', timings: 'timings.json' }

/** voice.wav, how long it lasts and where each block of the script starts, in seconds. */
export interface Voiceover {
  wav: string
  seconds: number
  starts: number[]
}

/** Where each voiced scene of the reel ends, on its time grid (hundredths of a second): where the
 * next script block starts, the last one where the voiceover ends. */
export function sceneEnds(voiceover: Voiceover): number[] {
  return [...voiceover.starts.slice(1), voiceover.seconds].map((end) => round(end, 2))
}

/** The names of the two files: those `[files]` of the speech_voice settings of the brand pack
 * declares, the voice commands' for the others and without the settings. */
export function fileNames(pack: Brand): FileNames {
  const settings = pack.knowledge.get(KEY)
  if (settings === undefined || !pypath.isFile(settings)) return { ...DEFAULT_NAMES }
  let data: py.PyDict
  try {
    data = toml.loads(readFileSync(settings, 'utf8'))
  } catch (error) {
    if (error instanceof toml.TOMLDecodeError) throw new AssetsReadError(`${settings}: not TOML (${error.message})`)
    throw error
  }
  const files = data.get('files') ?? new Map()
  const voice = py.isDict(files) ? files.get('voice') : undefined
  const timings = py.isDict(files) ? files.get('timings') : undefined
  return {
    wav: voice === undefined ? DEFAULT_NAMES.wav : `${py.str(voice)}.wav`,
    timings: timings === undefined ? DEFAULT_NAMES.timings : py.str(timings),
  }
}

/** The voices folder of the post `cf`, in the folder of its state. */
export function voicesFolder(config: Config, cf: string, content: string): string {
  return pypath.join(paths.postFolder(config, cf, content), FOLDER)
}

/** The voiceover of the post `cf` for a reel of `scenes` scenes; null without one. Stops if only
 * one of the two files is there or if the script has more blocks than the reel scenes. */
export function found(config: Config, pack: Brand, cf: string, content: string, scenes: number): Voiceover | null {
  const folder = voicesFolder(config, cf, content)
  const names = fileNames(pack)
  const wav = pypath.join(folder, names.wav)
  const timings = pypath.join(folder, names.timings)
  if (!pypath.isFile(wav) && !pypath.isFile(timings)) return null
  for (const [present, missing] of [
    [wav, timings],
    [timings, wav],
  ] as const) {
    if (!pypath.isFile(missing)) throw new AssetsReadError(`${cf}: ${present} without ${pypath.name(missing)}, the voiceover needs both`)
  }
  const seconds = length(wav)
  const starts = startsOf(timings, seconds)
  if (starts.length > scenes) {
    throw new AssetsReadError(`${cf}: the voiceover has ${starts.length} blocks and the reel ${scenes} scenes: one script block per scene`)
  }
  return { wav, seconds, starts }
}

/** A JSON number that is not a bool: int or float. */
const isNumber = (value: py.Py | undefined): value is number | bigint => typeof value === 'number' || typeof value === 'bigint'

/** Python's text of a file, or the one line of its OSError. */
function text(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch (error) {
    throw new AssetsReadError(py.oserror(error, file))
  }
}

/** Where each word of the script starts, in seconds of voice.wav, from the optional `words` of
 * the blocks of timings.json; none without them. Stops if a block has `words` that are not a list
 * of words with their start in seconds. */
export function wordStarts(timings: string): number[] {
  const blocks = pyjson.loads(text(timings))
  const starts: number[] = []
  ;(py.isList(blocks) ? blocks : []).forEach((block, index) => {
    const words = py.isDict(block) ? (block.get('words') ?? []) : []
    for (const word of py.isList(words) ? words : [null]) {
      const start = py.isDict(word) ? word.get('start') : undefined
      if (!isNumber(start)) throw new AssetsReadError(`${timings}: block ${index + 1} has a word without a start in seconds`)
      starts.push(Number(start))
    }
  })
  return starts.sort((a, b) => a - b)
}

/** How long voice.wav lasts, in seconds; stops if it is not a WAV. */
export function length(wav: string): number {
  try {
    const audio = readWav(wav)
    return audio.frames / audio.rate
  } catch (error) {
    if (error instanceof WaveError) throw new AssetsReadError(`${wav}: not a WAV (${error.message})`)
    throw new AssetsReadError(py.oserror(error, wav))
  }
}

/** The number as `{start:g}` writes it. */
const g = (x: number): string => general(x)

/** Where each block of the script starts, from timings.json. Stops if it is not a JSON list of
 * blocks with their `start` in seconds, or if a scene would last nothing. */
export function startsOf(timings: string, seconds: number): number[] {
  let blocks: py.Py
  try {
    blocks = pyjson.loads(text(timings))
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new AssetsReadError(`${timings}: not JSON (${error.message})`)
    throw error
  }
  if (!py.isList(blocks)) throw new AssetsReadError(`${timings}: not a list of blocks`)
  if (!blocks.length) throw new AssetsReadError(`${timings}: no block`)
  const starts: number[] = []
  blocks.forEach((block, index) => {
    const n = index + 1
    const start = py.isDict(block) ? block.get('start') : undefined
    if (!isNumber(start)) throw new AssetsReadError(`${timings}: block ${n} without a start in seconds`)
    const value = Number(start)
    if (starts.length && round(value, 2) <= round(starts[starts.length - 1]!, 2)) {
      throw new AssetsReadError(`${timings}: block ${n} starts at ${g(value)}, not after block ${n - 1}`)
    }
    starts.push(value)
  })
  const last = starts[starts.length - 1]!
  if (round(last, 2) >= round(seconds, 2)) {
    throw new AssetsReadError(`${timings}: block ${starts.length} starts at ${g(last)}, not before the end of the voiceover (${g(seconds)} seconds)`)
  }
  return starts
}

