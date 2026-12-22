/**
 * What the tests share: temporary projects, snapshots of what a step wrote, the fakes of the
 * golden bootstrap (contracts/compose/golden/generate.py: the Renderer's prepare and the still of
 * a Three.js model) and the Scene Plans written as ReelForge's json.dumps of its dataclasses.
 */

import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { composed, openScope, type Num, type PyDict, type Sound } from '../../src/models/index.ts'
import { py, pypath } from '../../src/project/index.ts'
import { main as own, type Place } from '../../src/compose/cli.ts'
import type * as compose from '../../src/compose/compose.ts'
import type { PostPlans } from '../../src/compose/plans.ts'
import type { Renderer } from '../../src/compose/renderer.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('compose') : own

export type FileContent = string | { base64: string }

/** A temporary root with `files` (null: removed). */
export function materialize(files: Record<string, FileContent | null>, root = realpathSync(mkdtempSync(join(tmpdir(), 'compose-')))): string {
  for (const [name, data] of Object.entries(files)) {
    const path = join(root, name)
    if (data === null) {
      rmSync(path, { force: true })
      continue
    }
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, typeof data === 'string' ? data : Buffer.from(data.base64, 'base64'))
  }
  return root
}

/** The files under `root` by path, as bytes. */
export function snapshot(root: string): Map<string, Buffer> {
  const found = new Map<string, Buffer>()
  const walk = (folder: string, prefix: string): void => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name)
      const shown = prefix ? `${prefix}/${name}` : name
      if (statSync(path).isDirectory()) walk(path, shown)
      else found.set(shown, readFileSync(path))
    }
  }
  walk(root, '')
  return found
}

/** A file's content as the golden files keep it: text with <ROOT>, or base64. */
export function shown(data: Buffer, root: string): FileContent {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replaceAll(root, '<ROOT>')
  } catch {
    return { base64: data.toString('base64') }
  }
}

/** What changed between two snapshots: the files written (new or changed) and removed. */
export function changes(before: Map<string, Buffer>, after: Map<string, Buffer>, root: string): { written: Record<string, FileContent>; removed: string[] } {
  const written: Record<string, FileContent> = {}
  for (const [name, data] of after) if (!before.get(name)?.equals(data)) written[name] = shown(data, root)
  const removed = [...before.keys()].filter((name) => !after.has(name)).sort()
  return { written, removed }
}

/** json.dumps(value, sort_keys=True) of the controls of a still. */
function sortedJson(value: py.Py): string {
  const sorted = (item: py.Py): py.Py => (py.isDict(item) ? new Map(py.sorted(item.keys()).map((key) => [key, sorted(item.get(key)!)])) : py.isList(item) ? item.map(sorted) : item)
  return py.dumps(sorted(value))
}

/** The fake Renderer of the golden bootstrap; what it prints goes to `print`. */
export function fakeRenderer(cwd: string, print: (line: string) => void): Renderer {
  return {
    async prepare(cf, content, out, formats, options = {}) {
      const scope = await openScope(cwd, { cwd, warn: () => {} })
      const post = composed(cf, scope, content)
      const pack = options.brand ?? scope.brand
      for (const format of ['carousel', 'reel', 'image']) {
        if (!formats.includes(format)) continue
        const project = pypath.join(out, cf, format)
        mkdirSync(pypath.join(project, 'assets'), { recursive: true })
        const lines = [`<!-- ${cf} ${format} -->`, `<h1>${py.str(post.get('name'))}</h1>`, ...pack.fonts.map((font) => `<p>${font.family} ${pypath.name(font.file)}</p>`)]
        writeFileSync(pypath.join(project, 'index.html'), lines.join('\n') + '\n')
        for (const font of pack.fonts) copyFileSync(pypath.resolve(font.file, cwd), pypath.join(project, 'assets', pypath.name(font.file)))
        if (!options.quiet) print(project)
      }
    },
    render(cf) {
      throw new Error(`${cf}: the fake renders nothing`)
    },
    threePreview(project, model, controls) {
      const output = pypath.join(project, '.hyperframes', 'preview')
      mkdirSync(pypath.resolve(output, cwd), { recursive: true })
      const png = pypath.join(output, 'frame-0001.png')
      writeFileSync(pypath.resolve(png, cwd), `PNG ${model} ${sortedJson(controls)}`)
      return pypath.resolve(png, cwd)
    },
  }
}

export interface Done {
  stdout: string
  stderr: string
  exit: number
}

/** `forge-compose <argv>` in `cwd` (the process moves there), with the fakes of the golden
 * bootstrap. */
export async function cli(argv: string[], cwd: string, extra: Partial<Place> = {}): Promise<Done> {
  let stdout = ''
  let stderr = ''
  const before = process.cwd()
  process.chdir(cwd)
  try {
    const place: Place = { cwd, renderer: fakeRenderer(cwd, (line) => void (stdout += line + '\n')), ...extra }
    const exit = await main(argv, { stdout: (text) => void (stdout += text), stderr: (text) => void (stderr += text) }, place)
    return { stdout, stderr, exit }
  } finally {
    process.chdir(before)
  }
}

// --- The Scene Plans as ReelForge's dataclasses, for json.dumps ------------------------------

type Json = py.Json
const int = (value: number | bigint): bigint => BigInt(value)
const pairs = <T>(items: Array<[number, T]>, value: (item: T) => Json, first?: Num): Json => items.map(([at, item], i) => [i === 0 && first !== undefined ? first : at, value(item)])

function sound(cue: Sound | null): Json {
  if (cue === null) return null
  return { id: cue.id, src: cue.src, seconds: cue.seconds, volume: cue.volume, at: cue.at, fade_in: cue.fadeIn, fade_out: cue.fadeOut, role: cue.role }
}

function patch(found: { src: string; x: number; y: number; w: number; h: number }): Json {
  return { src: found.src, x: found.x, y: found.y, w: found.w, h: found.h }
}

function talking(pose: compose.TalkingScene['pose']): Json {
  return { pose: pose.pose, width: int(pose.width), height: int(pose.height), mouths: pose.mouths.map(([viseme, found]) => [viseme, patch(found)]) }
}

function talkingScene(scene: compose.TalkingScene | null, start: Num): Json {
  if (scene === null) return null
  return {
    pose: talking(scene.pose),
    visemes: pairs(scene.visemes, (viseme) => viseme, start),
    bob_frame: scene.bobFrame,
    bob: scene.bob.map(([at, level]) => [at, level]),
    poses: pairs(scene.poses, talking),
    blink: scene.blink === null ? null : { eyelids: scene.blink.eyelids.map(([pose, found]) => [pose, patch(found)]), duration: scene.blink.duration, times: scene.blink.times.map(([at, pose]) => [at, pose]) },
  }
}

function sources(found: compose.Sources | null): Json {
  if (found === null) return null
  const cover = found.cover
  return {
    presenter: found.presenter === null ? null : { folder: found.presenter.folder, poses: found.presenter.poses },
    illustrations: found.illustrations,
    cover: cover === null ? null : { art: cover.art === null ? null : '<art>', cf: cover.cf, content: cover.content, hook_size: cover.hookSize },
  }
}

const slide = (value: PyDict): Json => value as unknown as Json

/** The PostPlans as the oracle's plain(): its dataclasses as JSON objects with Python's keys. */
export function plainPlans(plans: PostPlans): Json {
  const carousel = plans.carousel
  const reel = plans.reel
  const image = plans.image
  const spoken = plans.voiceover
  return {
    carousel:
      carousel === null
        ? null
        : {
            slides: carousel.slides.map((item) => ({ slide: slide(item.slide), block: item.block, number: item.number, start: item.start, seconds: item.seconds })),
            sources: sources(carousel.sources),
            total: BigInt(carousel.slides.length),
            seconds: carousel.slides.reduce((total, item) => total + item.seconds, 0n),
          },
    reel:
      reel === null
        ? null
        : {
            scenes: reel.scenes.map((scene) => ({ slide: slide(scene.slide), block: scene.block, start: scene.start, seconds: scene.seconds, sounds: scene.sounds.map(sound), presenter: talkingScene(scene.presenter, scene.start) })),
            cuts: reel.cuts.map((cut) => ({ start: cut.start, colour: cut.colour, whoosh: sound(cut.whoosh) })),
            music: sound(reel.music),
            voiceover: sound(reel.voiceover),
            seconds: reel.seconds,
            music_after_cuts: reel.musicAfterCuts,
            sources: sources(reel.sources),
          },
    image: image === null ? null : { slide: slide(image.slide), block: image.block, seconds: image.seconds, sources: sources(image.sources) },
    voiceover:
      spoken === null
        ? null
        : {
            wav: spoken.wav,
            seconds: spoken.seconds,
            starts: spoken.starts,
            track:
              spoken.track === null
                ? null
                : {
                    mouth_rate: spoken.track.mouthRate,
                    lead: spoken.track.lead,
                    visemes: spoken.track.visemes,
                    bob_rate: spoken.track.bobRate,
                    bob: spoken.track.bob,
                    blink_duration: spoken.track.blinkDuration,
                    blinks: spoken.track.blinks,
                    poses: spoken.track.poses.map(([at, pose]) => [at, pose]),
                  },
          },
  }
}
