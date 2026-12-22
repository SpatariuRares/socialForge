/**
 * The footage of a montage reel: the author's clips cut by an edit decision list.
 * `<post>/cuts.json` lists the cuts in order, each a stretch of a clip of the footage folder
 * (`footage` of copy.json, relative to the project root and outside the post folder, so the
 * delivery fingerprint never hashes gigabytes), with an optional punch-in:
 *
 *     [{"clip": "take4.mov", "in": 0.0, "out": 5.8},
 *      {"clip": "take4.mov", "in": 5.9, "out": 16.62, "zoom": 1.12, "focus": [0.45, 0.47]}]
 *
 * A clip with no video (a voice over recorded alone, a .wav) plays over the `backdrop` of
 * copy.json, a file of the footage folder: a video looped along the timeline, or a still image.
 *
 * `assemble` burns the cuts into `<renders>/<id>/montage/footage.mp4` (1080×1920, 30 fps, H.264,
 * AAC) and writes the cut audio, cleaned, as `<post>/voices/voice.wav`; it encodes again only when
 * cuts.json, a clip (size and mtime) or the engine version change. `silences` finds the speech
 * ranges of a clip, the raw material of a cuts.json. Every ffprobe and ffmpeg call goes through
 * `run` (run.ts): the encodes through the async Runner, the probes of the check (`cutProblems`,
 * which the montage model calls while it composes a post, synchronously) through a ClipProbe on
 * the SyncRunner.
 *
 * Ported from ReelForge's reelforge/montage_media.py (develop after v0.16.0, fix d3bcfa5).
 */

import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { extname } from 'node:path'
import { py, pyjson, pypath } from '../project/index.ts'
import { fixed, general, round } from '../util/pyformat.ts'
import { colorTransfer, duration, filters, hasStream, streamArgs } from './probe.ts'
import { MediaError, run, runSync, type Runner, type SyncRunner } from './run.ts'

export const CUTS = 'cuts.json'
/** The voice of the post, where the Voiceover reads it (voiceover FOLDER, FileNames.wav). */
export const VOICES = 'voices'
export const VOICE = 'voice.wav'
export const WIDTH = 1080
export const HEIGHT = 1920
export const FPS = 30
export const RATE = 48000
/** The audio fade at each end of a cut, so no cut clicks; a quarter of a very short cut. */
export const FADE = 0.012
/** The cleaning of the cut audio: rumble off, light denoise, gentle compression. */
export const CLEAN = 'highpass=f=80,afftdn=nr=8:nf=-50,acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120'
/** The transfers of HDR video: HLG and PQ, tone-mapped to SDR bt709. */
export const HDR = ['arib-std-b67', 'smpte2084']
/** The clips of a footage folder, by extension. */
export const MEDIA = new Set(['.mov', '.mp4', '.m4v', '.mkv', '.webm', '.avi', '.wav', '.m4a', '.mp3', '.aac', '.flac'])
/** The still images a backdrop may be, by extension (any other file is a video, looped). */
export const STILLS = new Set(['.png', '.jpg', '.jpeg', '.webp'])
/** How far past the end of its clip a cut may end, for the rounding of the durations. */
export const SLACK = 0.05
export const SDR_TAGS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709']

/** cuts.json is missing or malformed, or the cuts do not fit their clips: the message says which
 * cut and why. */
export class MontageError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MontageError'
  }
}

/** One cut: from `start` to `end` seconds of `clip`, cropped around `focus` (x, y from 0 to 1 of
 * the frame) by `zoom` (1 the whole frame). */
export interface Cut {
  clip: string
  start: number
  end: number
  zoom: number
  focus: [number, number]
}

export const cut = (clip: string, start: number, end: number, zoom = 1.0, focus: [number, number] = [0.5, 0.5]): Cut => ({ clip, start, end, zoom, focus })

/** The assembled footage, its voice and how long they last, in seconds of the cut timeline. */
export interface Assembly {
  footage: string
  voice: string
  seconds: number
}

/** What the montage reads of a clip while it checks the cuts, synchronously: how long it lasts,
 * whether it has a video stream (a voice over recorded alone has none). */
export interface ClipProbe {
  seconds(clip: string): number
  hasVideo(clip: string): boolean
}

/** The ClipProbe on ffprobe, through the SyncRunner. */
export function ffprobeClips(runner: SyncRunner = runSync): ClipProbe {
  return {
    seconds(clip) {
      const found = runner(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', clip]).stdout.toString().trim()
      const seconds = Number(found)
      if (found === '' || Number.isNaN(seconds)) throw new MediaError(`${clip}: ffprobe gives no duration`)
      return seconds
    },
    hasVideo(clip) {
      return runner(streamArgs(clip, 'v')).stdout.toString().trim() !== ''
    },
  }
}

export const FFPROBE_CLIPS: ClipProbe = ffprobeClips()

/** What the steps that encode take: the Runner of ffmpeg and ffprobe, the ClipProbe of the check
 * and the engine version the assembly depends on. */
export interface Media {
  runner?: Runner
  clips?: ClipProbe
  engine?: string
}

/** The version of this package, the engine an assembly depends on. */
export function engineVersion(): string {
  try {
    return (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version
  } catch {
    return 'unknown'
  }
}

type Copy = ReadonlyMap<string, py.Py>

const isNumber = (value: py.Py | undefined): value is number | bigint => py.isNumber(value)

/** The cuts of `<postFolder>/cuts.json`, in order, with zoom 1.0 and focus [0.5, 0.5] when they
 * are not given. MontageError when the file is missing, not JSON, or a cut lacks a field or has
 * one of the wrong type. */
export function loadCuts(postFolder: string): Cut[] {
  const path = pypath.join(postFolder, CUTS)
  if (!pypath.isFile(path)) throw new MontageError(`${path} is missing: list the cuts of the footage there`)
  let found: py.Py
  try {
    found = pyjson.loads(pypath.readText(path))
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) throw new MontageError(`${path}: not JSON (${error.message})`)
    throw error
  }
  if (!py.isList(found) || !found.length) throw new MontageError(`${path}: a list of cuts, [{"clip": …, "in": …, "out": …}, …]`)
  return found.map((item, index) => {
    const where = `${path}: cut ${index + 1}`
    if (!py.isDict(item)) throw new MontageError(`${where}: an object with \`clip\`, \`in\` and \`out\``)
    const clip = item.get('clip')
    if (typeof clip !== 'string' || !clip) throw new MontageError(`${where}: \`clip\` is the file name of a clip of the footage`)
    for (const key of ['in', 'out']) {
      if (!isNumber(item.get(key))) throw new MontageError(`${where}: \`${key}\` is a number of seconds of the clip`)
    }
    const zoom = item.has('zoom') ? item.get('zoom') : 1.0
    if (!isNumber(zoom)) throw new MontageError(`${where}: \`zoom\` is a number, 1.0 for the whole frame`)
    const focus = item.has('focus') ? item.get('focus') : [0.5, 0.5]
    if (!(py.isList(focus) && focus.length === 2 && focus.every(isNumber))) throw new MontageError(`${where}: \`focus\` is [x, y], each from 0 to 1`)
    return cut(clip, Number(item.get('in')), Number(item.get('out')), Number(zoom), [Number(focus[0]), Number(focus[1])])
  })
}

/** The footage folder of the post, from `footage` of copy.json. MontageError without it or when
 * it is not a folder. */
export function footageFolder(projectRoot: string, copy: Copy): string {
  const footage = copy.get('footage')
  if (typeof footage !== 'string' || !footage) throw new MontageError('copy.json has no `footage`: the folder of the clips, relative to the project root')
  const folder = pypath.join(projectRoot, footage)
  if (!pypath.isDir(folder)) throw new MontageError(`the footage folder ${footage} is missing in ${projectRoot}`)
  return folder
}

/** The backdrop of the clips without video, from `backdrop` of copy.json (a file of the footage
 * folder); null without one. */
export function backdrop(projectRoot: string, copy: Copy): string | null {
  const name = copy.get('backdrop')
  if (!py.truthy(name)) return null
  return pypath.join(footageFolder(projectRoot, copy), py.str(name))
}

/** What keeps `cuts` from being assembled, one line each, naming the cut (from 1) and its clip:
 * the footage folder missing, a clip missing, `in` not before `out`, `out` past the end of the
 * clip, a zoom under 1, a focus outside 0-1, a clip without video and no `backdrop`, a `backdrop`
 * missing from the footage folder. */
export function cutProblems(projectRoot: string, copy: Copy, cuts: readonly Cut[], clips: ClipProbe = FFPROBE_CLIPS): string[] {
  let folder: string
  let behind: string | null
  try {
    folder = footageFolder(projectRoot, copy)
    behind = backdrop(projectRoot, copy)
  } catch (error) {
    if (error instanceof MontageError) return [error.message]
    throw error
  }
  const problems: string[] = []
  const footage = py.str(copy.get('footage'))
  if (behind !== null && !pypath.isFile(behind)) problems.push(`backdrop: ${py.str(copy.get('backdrop'))} is not in ${footage}`)
  const blind = new Set<string>()
  const lengths = new Map<string, number>()
  for (const [index, found] of cuts.entries()) {
    const where = `cut ${index + 1} (${found.clip})`
    const clip = pypath.join(folder, found.clip)
    if (!pypath.isFile(clip)) {
      problems.push(`${where}: ${found.clip} is not in ${footage}`)
      continue
    }
    if (found.start < 0 || found.start >= found.end) problems.push(`${where}: in ${py.repr(found.start)} is not before out ${py.repr(found.end)}`)
    else {
      if (!lengths.has(found.clip)) lengths.set(found.clip, clips.seconds(clip))
      const length = lengths.get(found.clip)!
      if (found.end > length + SLACK) problems.push(`${where}: out ${py.repr(found.end)} is past the end of the clip (${fixed(length, 2)} s)`)
    }
    if (!blind.has(found.clip) && !clips.hasVideo(clip)) {
      blind.add(found.clip)
      if (!copy.has('backdrop')) problems.push(`${where}: ${found.clip} has no video: add \`backdrop\` to copy.json, a video or an image of the footage folder to play behind it`)
    }
    if (found.zoom < 1) problems.push(`${where}: zoom ${py.repr(found.zoom)} is under 1, a punch-in only goes closer`)
    if (!found.focus.every((value) => value >= 0 && value <= 1)) problems.push(`${where}: focus ${py.repr(found.focus)} is outside 0-1`)
  }
  return problems
}

const tonemaps = new WeakMap<Runner, Promise<boolean>>()

/** Whether the ffmpeg of `runner` has zscale and tonemap, for a true HDR tone mapping (asked once
 * per runner). */
export function hasTonemap(runner: Runner = run): Promise<boolean> {
  let found = tonemaps.get(runner)
  if (found === undefined) {
    found = filters(runner).then((list) => ['zscale', 'tonemap'].every((name) => new RegExp(`\\s${name}\\s`).test(list)))
    tonemaps.set(runner, found)
  }
  return found
}

/** The filters that bring a video of `transfer` to SDR bt709, ending with a comma; none for SDR.
 * Without zscale the gamut is converted only: HLG stays watchable, PQ looks flatter. */
async function toSdr(transfer: string, runner: Runner): Promise<string> {
  if (!HDR.includes(transfer)) return ''
  if (await hasTonemap(runner)) return 'zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=hable:desat=0,zscale=t=bt709:m=bt709:r=tv,'
  return 'colorspace=all=bt709:iall=bt2020:itrc=bt2020-10:fast=1,'
}

/** How many frames the cut lasts on the 30 fps timeline, at least one. */
export function frames(found: Cut): number {
  return Math.max(1, round((found.end - found.start) * FPS, 0))
}

/** The video of one cut: tone-mapped if HDR, the largest 9:16 window cropped by `zoom` around
 * `focus`, at 1080×1920 and 30 fps, exactly `count` frames. */
function video(found: Cut, sdr: string, count: number): string {
  const [fx, fy] = found.focus
  const z = general(found.zoom)
  const crop =
    `crop=w='trunc(min(iw,ih*9/16)/${z}/2)*2':h='trunc(min(ih,iw*16/9)/${z}/2)*2'` +
    `:x='clip(${general(fx)}*iw-ow/2,0,iw-ow)':y='clip(${general(fy)}*ih-oh/2,0,ih-oh)'`
  return (
    `[0:v]${sdr}${crop},scale=${WIDTH}:${HEIGHT}:flags=lanczos,fps=${FPS},` +
    'setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=1,' +
    `trim=end_frame=${count},setpts=PTS-STARTPTS[v]`
  )
}

/** The audio of one cut, mono 48 kHz, exactly `seconds` long, faded in and out. */
function audio(source: string, seconds: number): string {
  const fade = Math.min(FADE, seconds / 4)
  return (
    `[${source}]aformat=sample_fmts=s16:sample_rates=${RATE}:channel_layouts=mono,` +
    `apad=whole_dur=${fixed(seconds, 6)},atrim=end=${fixed(seconds, 6)},asetpts=PTS-STARTPTS,` +
    `afade=t=in:d=${general(fade)},afade=t=out:st=${fixed(seconds - fade, 6)}:d=${general(fade)}[a]`
  )
}

/** The inputs of the backdrop for a cut that starts `at` seconds into the timeline: a still held,
 * or a video looped and picked up where the previous cut left it. */
function behindInputs(behind: string, at: number, seconds: number, clips: ClipProbe): string[] {
  if (STILLS.has(extname(behind).toLowerCase())) return ['-loop', '1', '-framerate', String(FPS), '-t', fixed(seconds + 0.1, 6), '-i', behind]
  const offset = at % Math.max(clips.seconds(behind), 1 / FPS)
  return ['-stream_loop', '-1', '-ss', fixed(offset, 6), '-t', fixed(seconds + 0.1, 6), '-i', behind]
}

/** One cut encoded alone as `target` (H.264 and PCM, frame-exact); its seconds. A clip without
 * video plays over `behind`, the backdrop, from `at` seconds of the timeline. */
async function segment(clip: string, found: Cut, target: string, behind: string | null, at: number, runner: Runner, clips: ClipProbe): Promise<number> {
  const count = frames(found)
  const seconds = count / FPS
  const sounded = await hasStream(clip, 'a', runner)
  const own = ['-ss', fixed(found.start, 6), '-t', fixed(seconds + 0.1, 6), '-i', clip]
  let inputs: string[]
  let picture: string
  let sound: string
  if (behind !== null && !clips.hasVideo(clip)) [inputs, picture, sound] = [[...behindInputs(behind, at, seconds, clips), ...own], behind, '1:a']
  else [inputs, picture, sound] = [own, clip, '0:a']
  if (!sounded) {
    inputs = [...inputs, '-f', 'lavfi', '-t', fixed(seconds, 6), '-i', `anullsrc=r=${RATE}:cl=mono`]
    sound = `${inputs.filter((arg) => arg === '-i').length - 1}:a`
  }
  const graph = `${video(found, await toSdr(await colorTransfer(picture, runner), runner), count)};${audio(sound, seconds)}`
  await runner([
    'ffmpeg', '-v', 'error', '-y', ...inputs, '-filter_complex', graph,
    '-map', '[v]', '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', '-pix_fmt', 'yuv420p',
    '-r', String(FPS), ...SDR_TAGS, '-map', '[a]', '-c:a', 'pcm_s16le', '-ar', String(RATE),
    target,
  ])
  return seconds
}

/** What the assembly depends on: cuts.json, the size and mtime of each clip and of the backdrop,
 * the engine. */
function stampOf(postFolder: string, folder: string, cuts: readonly Cut[], behind: string | null, engine: string): py.PyDict {
  const names = new Set(cuts.map((found) => found.clip))
  if (behind !== null) names.add(pypath.relativeTo(behind, folder) ?? pypath.name(behind))
  const clips = new Map<string, py.Py>()
  for (const name of py.sorted(names)) {
    const info = statSync(pypath.join(folder, name), { bigint: true })
    clips.set(name, [info.size, info.mtimeNs])
  }
  const digest = createHash('sha256').update(readFileSync(pypath.join(postFolder, CUTS))).digest('hex')
  return new Map<string, py.Py>([
    ['cuts', digest],
    ['clips', clips],
    ['engine', engine],
  ])
}

/** The cuts of the post assembled into `<renders>/<id>/montage/footage.mp4` and
 * `<post>/voices/voice.wav`, the id being the name of the post folder. Unchanged cuts.json, clips
 * and engine: the files already there, not encoded again. MontageError on the problems of
 * loadCuts and cutProblems, before encoding anything. */
export async function assemble(projectRoot: string, postFolder: string, rendersFolder: string, copy: Copy, media: Media = {}): Promise<Assembly> {
  const runner = media.runner ?? run
  const clips = media.clips ?? FFPROBE_CLIPS
  const cuts = loadCuts(postFolder)
  const problems = cutProblems(projectRoot, copy, cuts, clips)
  if (problems.length) throw new MontageError(problems.join('\n'))
  const folder = footageFolder(projectRoot, copy)
  const target = pypath.join(rendersFolder, pypath.name(postFolder), 'montage')
  const footage = pypath.join(target, 'footage.mp4')
  const voice = pypath.join(postFolder, VOICES, VOICE)
  const stampFile = pypath.join(target, 'stamp.json')
  const behind = backdrop(projectRoot, copy)
  const stamp = stampOf(postFolder, folder, cuts, behind, media.engine ?? engineVersion())
  if (pypath.isFile(stampFile) && pypath.isFile(footage) && pypath.isFile(voice)) {
    const kept = pyjson.loads(pypath.readText(stampFile))
    if (py.isDict(kept) && py.equal(kept.get('source'), stamp)) return { footage, voice, seconds: Number(kept.get('seconds')) }
  }
  const work = pypath.join(target, 'work')
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  mkdirSync(pypath.parent(voice), { recursive: true })
  rmSync(stampFile, { force: true })
  let seconds = 0.0
  const segments: string[] = []
  for (const [index, found] of cuts.entries()) {
    const file = pypath.join(work, `cut-${String(index + 1).padStart(3, '0')}.mkv`)
    seconds += await segment(pypath.join(folder, found.clip), found, file, behind, seconds, runner, clips)
    segments.push(file)
  }
  const listing = pypath.join(work, 'cuts.txt')
  writeFileSync(listing, segments.map((file) => `file '${pypath.name(file)}'\n`).join(''))
  await runner([
    'ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', listing,
    '-filter_complex', `[0:a]${CLEAN},asplit=2[f][w]`,
    '-map', '0:v', '-c:v', 'copy', '-map', '[f]', '-c:a', 'aac', '-b:a', '192k',
    '-ar', String(RATE), '-movflags', '+faststart', footage,
    '-map', '[w]', '-c:a', 'pcm_s16le', '-ar', String(RATE), '-ac', '1', voice,
  ])
  rmSync(work, { recursive: true, force: true })
  seconds = round(seconds, 6)
  writeFileSync(stampFile, py.dumps(new Map<string, py.Py>([['source', stamp], ['seconds', seconds]]), 2) + '\n')
  return { footage, voice, seconds }
}

const SILENCE = /silence_(start|end): (-?[\d.]+)/g

/** The settings of `silences`: silencedetect's level and length, the pads around the voice and
 * the gap under which two ranges merge. */
export interface Detection {
  noiseDb: number
  minSilence: number
  padIn: number
  padOut: number
  mergeGap: number
}

export const DETECTION: Detection = { noiseDb: -38, minSilence: 0.32, padIn: 0.07, padOut: 0.1, mergeGap: 0.06 }

/** The speech ranges of `clip`, in seconds: what lies between the silences ffmpeg's
 * silencedetect finds (under `noiseDb` dB for at least `minSilence` s), each range starting
 * `padIn` before the voice and ending `padOut` after it, ranges closer than `mergeGap` merged,
 * those shorter than 0.05 s dropped. */
export async function silences(clip: string, settings: Partial<Detection> = {}, runner: Runner = run): Promise<Array<[number, number]>> {
  const { noiseDb, minSilence, padIn, padOut, mergeGap } = { ...DETECTION, ...settings }
  const done = await runner([
    'ffmpeg', '-hide_banner', '-nostats', '-vn', '-i', clip,
    '-af', `silencedetect=n=${general(noiseDb)}dB:d=${general(minSilence)}`, '-f', 'null', '-',
  ])
  const log = done.stderr.toString()
  const length = await duration(clip, runner)
  const quiet: Array<[number, number]> = []
  for (const [, kind, value] of log.matchAll(SILENCE)) {
    if (kind === 'start') quiet.push([Math.max(0.0, Number(value)), length])
    else if (quiet.length) quiet[quiet.length - 1]![1] = Number(value)
  }
  const ranges: Array<[number, number]> = []
  let cursor = 0.0
  for (const [start, end] of quiet) {
    if (start - cursor > 0.05) ranges.push([cursor, Math.min(length, start + padOut)])
    cursor = end >= length ? length : Math.max(cursor, end - padIn)
  }
  if (length - cursor > 0.05) ranges.push([cursor, length])
  const merged: Array<[number, number]> = []
  for (const [start, end] of ranges) {
    const last = merged[merged.length - 1]
    if (last && start - last[1] < mergeGap) last[1] = Math.max(last[1], end)
    else merged.push([start, end])
  }
  return merged.map(([start, end]) => [round(start, 3), round(end, 3)])
}

/** The clips of a footage folder, by name. */
export function clips(folder: string): string[] {
  return readdirSync(folder)
    .map((name) => pypath.join(folder, name))
    .filter((path) => MEDIA.has(extname(path).toLowerCase()))
    .sort(pypath.comparePaths)
}
