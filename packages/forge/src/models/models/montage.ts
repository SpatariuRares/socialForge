/**
 * The montage model (`"format": "montage"`): a reel cut from the author's own footage, only a
 * reel. The Engine assembles the footage from cuts.json (packages/forge/src/media's montage.ts,
 * `reelforge montage assemble`); this model reads its structure and the spoken words of
 * words.json (words.ts), and lays over the footage the opener, the inserts anchored to the words
 * and the captions.
 *
 * Its fields in copy.json: `footage` (the folder of the clips, relative to the project root,
 * outside the post folder), `caption`, `cover_at` (seconds of the cut timeline for the cover, 0
 * without), `opener` (optional, `{"until": "<word ref>"}`: a voice-message bubble over the camera
 * until that word) and `inserts` (optional, each `{"at": "<word ref>", "seconds", "image", "kind":
 * "panel" | "card" | "sticker", "zoom": {"x", "y", "scale"}, "source"}`). A word ref is `"<word>"` or
 * `"<word>#<n>"` (words.ref). The rules that hold without slides apply to it as to every model:
 * the caption and the references of facts.json.
 *
 * Ported from ReelForge's reelforge/models/montage.py (develop after v0.16.0).
 */

import { writeFileSync } from 'node:fs'
import { voiceover, wav } from '../../assets/index.ts'
import { cutProblems as mediaCutProblems, FFPROBE_CLIPS, loadCuts, MontageError } from '../../media/montage.ts'
import { paths, py as projectPy, pypath } from '../../project/index.ts'
import { general, round } from '../../util/pyformat.ts'
import { ModelsError } from '../errors.ts'
import { readJson } from '../files.ts'
import * as postFormats from '../post-formats.ts'
import { get, isDict, isList, merged, str, truthy, type Py, type PyDict } from '../py.ts'
import { captionProblems, referenceProblems } from '../rules.ts'
import type { Scope } from '../scope.ts'
import { hookText } from '../texts.ts'
import { hostname } from '../url.ts'
import * as words from '../words.ts'
import { model, require, type Overlay, type OwnReel } from './model.ts'

export const FORMAT = 'montage'
export const FIELDS = ['footage', 'caption'] as const
/** The kinds of insert: `panel` covers the camera full screen, `card` floats over it, `sticker`
 * is the cut-out image alone, small, beside the author (one side, then the other). */
export const KINDS = ['panel', 'card', 'sticker'] as const
/** A montage of the author's voice sits a little louder than the other reels. */
export const LOUDNESS = -14.0
/** Where `reelforge montage assemble` writes the assembled footage, in the renders of the post. */
export const ASSEMBLED = 'montage/footage.mp4'
/** The bars of the voice message of the opener. */
export const BARS = 32

const isSeconds = (value: Py | undefined, positive = false): value is number | bigint => projectPy.isNumber(value) && (positive ? value > 0 : value >= 0)

/** A montage, from its folder `saved`: copy.json with its fields, cuts.json and words.json well
 * formed, the word refs of the opener and of the inserts on words of words.json, the images of
 * the inserts in the post folder, the inserts one after the other, their sources among the
 * research facts and the caption with the rules of every model. The composed post has the start
 * of each insert and the end of the opener, in seconds, and the images. */
export function compose(cf: string, saved: string, copy: PyDict, scope: Scope): PyDict {
  require(cf, copy, FIELDS, scope)
  let formats: string[]
  try {
    formats = postFormats.of(copy, scope.config.formats)
  } catch (error) {
    if (error instanceof postFormats.FormatsError) throw new ModelsError(`copy.json of ${cf}: ${error.message}`)
    throw error
  }
  if (formats.length !== 1 || formats[0] !== 'reel') throw new ModelsError(`copy.json of ${cf}: a montage makes only a reel, write "formats": ["reel"]`)
  const known = pypath.join(saved, 'facts.json')
  const found = pypath.exists(known) ? readJson(known) : new Map()
  const research = get(found, 'research', [])!
  const problems = cutProblems(saved, copy, scope)
  let spoken: words.Word[] | null
  try {
    spoken = words.load(saved)
  } catch (error) {
    if (!(error instanceof words.WordsError)) throw error
    spoken = null
    problems.push(error.message)
  }
  const coverAt = copy.has('cover_at') ? copy.get('cover_at') : 0n
  if (!isSeconds(coverAt)) problems.push('«cover_at» is a number of seconds of the cut timeline')
  const [opener, openerProblems] = openerOf(copy.has('opener') ? copy.get('opener')! : null, spoken)
  const [inserts, insertProblems] = insertsOf(copy.has('inserts') ? copy.get('inserts')! : [], spoken, saved, research)
  problems.push(...openerProblems, ...insertProblems)
  problems.push(...captionProblems(copy.get('caption'), found, scope))
  problems.push(...referenceProblems(found, []))
  if (problems.length) {
    const name = truthy(copy.get('name')) ? str(copy.get('name')) : cf
    throw new ModelsError(`the montage ${name} does not work:\n` + problems.join('\n'))
  }
  const images = [...new Set(inserts.map((insert) => pypath.join(saved, str(insert.get('image')))))]
  return merged(copy, {
    research,
    hook_text: hookText(str(copy.has('hook') ? copy.get('hook') : '')),
    cover_at: coverAt ?? 0n,
    inserts,
    images,
    ...(opener ? { opener } : {}),
  })
}

/** cuts.json missing or malformed, then each cut against the clips of the footage folder of
 * copy.json, relative to the project root: the clip there, `in` before `out`, `out` within the
 * clip (media's montage.cutProblems, with the clip probe of the scope). */
export function cutProblems(saved: string, copy: PyDict, scope: Scope): string[] {
  let cuts
  try {
    cuts = loadCuts(saved)
  } catch (error) {
    if (error instanceof MontageError) return [error.message]
    throw error
  }
  return mediaCutProblems(scope.config.root, copy, cuts, scope.clips ?? FFPROBE_CLIPS)
}

/** The start of the word `name` refers to; null and the problem if it refers to none. */
function at(where: string, name: Py | undefined, spoken: words.Word[] | null): [number | null, string[]] {
  if (spoken === null) return [null, []]
  if (typeof name !== 'string') return [null, [`${where}: a word ref is a text, «<word>» or «<word>#<n>»`]]
  try {
    return [words.ref(spoken, name).start, []]
  } catch (error) {
    if (error instanceof words.WordsError) return [null, [`${where}: ${error.message}`]]
    throw error
  }
}

/** The opener with its end, the start of the word of `until`. */
function openerOf(opener: Py, spoken: words.Word[] | null): [PyDict | null, string[]] {
  if (opener === null) return [null, []]
  if (!isDict(opener) || !opener.has('until')) return [null, ['opener: {"until": "<word ref>"}']]
  const [end, problems] = at('opener', opener.get('until'), spoken)
  if (end !== null && end <= 0) problems.push('opener: «until» is a word after the start')
  return [end ? merged(opener, { end }) : null, problems]
}

/** The inserts with their start, and what is wrong in them: the fields, the word ref, the image
 * in the post folder, the source among the research facts and the overlaps. */
function insertsOf(inserts: Py, spoken: words.Word[] | null, saved: string, research: Py): [PyDict[], string[]] {
  if (!isList(inserts)) return [[], ['«inserts» is a list of inserts']]
  const urls = (isList(research) ? research : []).filter(isDict).map((fact) => fact.get('url'))
  const folder = pypath.resolve(saved, process.cwd())
  const found: Array<[number, PyDict]> = []
  const problems: string[] = []
  for (const [index, insert] of inserts.entries()) {
    const n = index + 1
    const where = `insert ${n}`
    if (!isDict(insert)) {
      problems.push(`${where}: an object with at, seconds, image and kind`)
      continue
    }
    const [start, wrong] = at(where, insert.get('at'), spoken)
    if (!isSeconds(insert.get('seconds'), true)) wrong.push(`${where}: «seconds» is a number of seconds above 0`)
    if (!KINDS.some((kind) => kind === insert.get('kind'))) wrong.push(`${where}: «kind» is ${KINDS.join(' or ')}`)
    const image = insert.get('image')
    const path = typeof image === 'string' && image ? pypath.resolve(pypath.join(saved, image), process.cwd()) : null
    if (path === null || !pypath.isRelativeTo(path, folder) || path === folder) wrong.push(`${where}: «image» is a file of the post folder`)
    else if (!pypath.isFile(path)) wrong.push(`${where}: ${image as string} is not in ${saved}`)
    if (insert.has('zoom') && !zoomed(insert.get('zoom'))) wrong.push(`${where}: «zoom» is {x, y from 0 to 1, scale from 1}`)
    if (insert.has('source') && !urls.some((url) => projectPy.equal(url, insert.get('source')))) {
      wrong.push(`${where}: the source ${str(insert.get('source'))} is not a fact url in facts.json`)
    }
    problems.push(...wrong)
    if (!wrong.length && start !== null) found.push([n, merged(insert, { start })])
  }
  found.sort((a, b) => (a[1].get('start') as number) - (b[1].get('start') as number))
  for (let i = 0; i + 1 < found.length; i++) {
    const [before, first] = found[i]!
    const [after, second] = found[i + 1]!
    const end = round((first.get('start') as number) + Number(first.get('seconds')), 2)
    const begins = second.get('start') as number
    if (begins < end) problems.push(`insert ${after} (at «${str(second.get('at'))}», ${general(begins)} s) starts before insert ${before} ends (${general(end)} s)`)
  }
  return [found.map(([, insert]) => insert), problems]
}

function zoomed(zoom: Py | undefined): boolean {
  if (!isDict(zoom) || [...zoom.keys()].some((key) => !['x', 'y', 'scale'].includes(key))) return false
  const x = zoom.has('x') ? zoom.get('x') : 0.5
  const y = zoom.has('y') ? zoom.get('y') : 0.5
  const scale = zoom.has('scale') ? zoom.get('scale') : 1n
  return [x, y].every((value) => isSeconds(value) && value <= 1) && isSeconds(scale) && scale >= 1
}

/** The reel of a montage: the assembled footage under the whole reel (stops if `reelforge montage
 * assemble` has not written it), the cut voice as its Voiceover with the timings.json of
 * words.json, the opener and the inserts over the footage and the caption groups of the words,
 * all on the cut timeline; the cover at `cover_at`. */
export function reelPlan(cf: string, post: PyDict, content: string, out: string, scope: Scope, cwd: string): OwnReel {
  const folder = paths.postFolder(scope.config, cf, content)
  const footage = pypath.join(out, cf, ASSEMBLED)
  const names = voiceover.fileNames(scope.brand)
  const voice = pypath.join(folder, voiceover.FOLDER, names.wav)
  for (const needed of [footage, voice]) {
    if (!pypath.isFile(needed)) throw new ModelsError(`${cf}: ${needed} is missing: run \`reelforge montage assemble ${cf}\` first`)
  }
  let spoken: words.Word[]
  try {
    spoken = words.load(folder)
  } catch (error) {
    if (error instanceof words.WordsError) throw new ModelsError(`${cf}: ${error.message}`)
    throw error
  }
  writeTimings(pypath.join(pypath.parent(voice), names.timings), spoken)
  const seconds = round(voiceover.length(voice), 2)
  const overlays: Overlay[] = []
  const opener = post.get('opener')
  if (isDict(opener)) {
    const end = opener.get('end') as number
    overlays.push({ kind: 'opener', start: 0, seconds: end, fields: new Map([['levels', levels(voice, end, BARS)]]) })
  }
  let stickers = 0
  for (const insert of (post.get('inserts') ?? []) as PyDict[]) {
    const start = insert.get('start') as number
    const fields = new Map<string, Py>([['image', pypath.name(str(insert.get('image')))]])
    if (insert.get('kind') === 'sticker') {
      fields.set('side', stickers % 2 ? 'left' : 'right')
      stickers += 1
    }
    if (insert.has('zoom')) fields.set('zoom', merged({ x: 0.5, y: 0.5, scale: 1n }, insert.get('zoom') as PyDict))
    if (insert.has('source')) {
      const host = hostname(str(insert.get('source')))
      const site = truthy(host) ? host! : ''
      fields.set('site', site.startsWith('www.') ? site.slice(4) : site)
    }
    const length = round(Math.min(Number(insert.get('seconds')), seconds - start), 2)
    overlays.push({ kind: str(insert.get('kind')), start, seconds: length, fields })
  }
  const absolute = (path: string): string => (pypath.isAbsolute(path) ? pypath.normal(path) : pypath.join(cwd, path))
  const coverAt = post.get('cover_at')
  return {
    footage: { src: absolute(footage), seconds, audio: false },
    voice: { src: absolute(voice), seconds },
    seconds,
    overlays,
    captions: words.groups(spoken, seconds),
    cover: projectPy.isNumber(coverAt) ? Number(coverAt) : 0,
  }
}

/** The timings.json of the Voiceover from words.json, rewritten only when it changes. */
export function writeTimings(timings: string, spoken: readonly words.Word[]): void {
  const text = projectPy.dumps(words.timings(spoken), 2) + '\n'
  if (!pypath.isFile(timings) || pypath.readText(timings) !== text) writeFileSync(timings, text)
}

/** How loud the voice is in each of `bars` stretches of its first `until` seconds, from 0.2 to 1,
 * for the bars of the voice message; flat if the WAV is not 16-bit. */
export function levels(file: string, until: number, bars: number): number[] {
  const audio = wav.read(file)
  if (audio.sampleWidth !== 2) return Array.from({ length: bars }, () => 0.6)
  const count = Math.min(audio.frames, Math.trunc(until * audio.rate))
  const data = audio.data.subarray(0, count * audio.channels * 2)
  const mono: number[] = []
  for (let at = 0; at + 1 < data.length; at += 2 * audio.channels) mono.push(data.readInt16LE(at))
  const size = Math.max(1, Math.trunc(mono.length / bars))
  const rms = Array.from({ length: bars }, (_, n) => {
    let total = 0
    for (const value of mono.slice(n * size, (n + 1) * size)) total += value * value
    return (total / size) ** 0.5
  })
  const top = Math.max(...rms) || 1
  return rms.map((value) => round(0.2 + (0.8 * value) / top, 2))
}

export const MODEL = model({
  name: FORMAT,
  carousel: () => [],
  reel: () => [],
  compose,
  loudness: LOUDNESS,
  reelPlan,
  cover: (copy) => {
    const found = copy.has('cover_at') ? copy.get('cover_at') : 0n
    return isSeconds(found) ? Number(found) : 0.0
  },
})
