/**
 * The HyperFrames Renderer (ReelForge's render.py with hyperframes.HyperFrames): `prepare` (fill)
 * writes the project of each format of a post from its Scene Plan, `render` checks them, renders
 * the reel as MP4 (with its level and motion checks), the slides and the image as JPEG (an
 * animated slide as MP4, each slide cached under its key), the caption, handoff.json and the
 * project's checks after the render. It satisfies the Renderer of packages/content (`deliver`)
 * and of packages/compose (`sync`, `reference`, `three preview`).
 */

import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { compose, plans, type PrepareOptions, type Renderer } from '../compose/index.ts'
import { assetsCheck, checks, delivery, handoff, reelChecks } from '../content/index.ts'
import { duration, FFMPEG, jpeg, montage, run as mediaRun, type MediaProbe, type Runner } from '../media/index.ts'
import { composed, openScope, PyException, type Download, type Num, type PyDict, type Scope } from '../models/index.ts'
import { paths, py, pypath, type Brand } from '../project/index.ts'
import { guard } from '../reader/choice.ts'
import { ReaderTestError } from '../reader/errors.ts'
import { RenderError } from './errors.ts'
import { defaultSpawner, hyperframes, check as hfCheck, type Spawner } from './hyperframes.ts'
import { ANIMATED, copyProjectFiles, writeCarousel, writeImage, writeMontage, writePreview, writeReel, type Writing } from './pages.ts'
import { abs, MUSIC_ASSET, PACKAGE, stagedFootage, stagedPatches, stagedSounds, stagedSources, VOICE_ASSET } from './staging.ts'
import { g } from './text.ts'

const CAROUSEL = plans.CAROUSEL
const REEL = plans.REEL
const IMAGE = plans.IMAGE
const CAPTION = 'caption'
/** The name of the Renderer in the key of a cached slide (ReelForge's type name). */
const RENDERER_TYPE = 'HyperFrames'
// The fields of a post that no slide draws, and the lists of slides of a post.
const UNDRAWN = ['caption']
const SLIDE_LISTS = ['slides', 'news']

/** What the Renderer needs from where it runs. Everything but `cwd` has a default: the scope of
 * the project found from `cwd`, the standard output and error, the bundled HyperFrames with the
 * browser found, ffmpeg and ffprobe, the download of a photo, the checks after the render. */
export interface RenderPlace {
  cwd: string
  scope?: Scope | (() => Promise<Scope>)
  stdout?: (text: string) => void
  stderr?: (text: string) => void
  hyperframes?: Spawner
  runner?: Runner
  /** How a montage reads its clips while it checks its cuts (ffprobe by default). */
  clips?: montage.ClipProbe
  probe?: MediaProbe
  download?: Download
  checks?: checks.Spawn
  env?: NodeJS.ProcessEnv
  /** The engine part of the key of a cached slide: delivery.slideFingerprint by default. */
  slideBase?: (source: string, scope: Scope) => string
  /** The text a slide key hashes, as the tests fix it: the text itself by default. */
  slideText?: (text: string) => string
}

/** The photo at `url`, as urllib.request.urlopen(url, timeout=60).read() gives it. */
export const download: Download = (url) => {
  const script = "const r=await fetch(process.argv[1],{signal:AbortSignal.timeout(60000)});if(!r.ok){console.error('HTTP Error '+r.status+': '+r.statusText);process.exit(1)}process.stdout.write(Buffer.from(await r.arrayBuffer()))"
  try {
    return execFileSync(process.execPath, ['--input-type=module', '-e', script, url], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    const reason = String((error as { stderr?: Buffer }).stderr ?? '').trim().split('\n').pop() || 'no answer'
    throw new RenderError(`${url}: the photo cannot be downloaded (${reason})`)
  }
}

/** The scope with another brand pack (the reference's stand-in fonts), its catalog and models
 * still read lazily. */
function withBrand(scope: Scope, brand: Brand): Scope {
  return Object.defineProperties({}, { ...Object.getOwnPropertyDescriptors(scope), brand: { value: brand, enumerable: true } }) as Scope
}

/** json.dumps(value, ensure_ascii=False, sort_keys=True, default=str). */
function sortedDumps(value: py.Py | undefined): string {
  const sorted = (item: py.Py | undefined): py.Py => {
    if (item instanceof Map) return new Map([...item].sort(([a], [b]) => py.compare(String(a), String(b))).map(([key, inner]) => [key, sorted(inner)]))
    if (Array.isArray(item)) return item.map(sorted)
    return item === undefined ? null : item
  }
  return py.dumps(sorted(value) as py.Json)
}

/** The engine code of this package: the folder of the running module (src/ or dist/). */
const CODE = dirname(fileURLToPath(import.meta.url))

export class HyperFrames implements Renderer {
  readonly name = 'hyperframes'
  readonly carouselTemplate = join(PACKAGE, 'formats', 'carousel', 'hyperframes', 'index.html')
  readonly places: readonly string[] = [join(PACKAGE, 'formats'), join(PACKAGE, 'assets'), join(PACKAGE, 'three'), CODE]
  private readonly place: RenderPlace
  private opened: Promise<Scope> | null = null

  constructor(place: RenderPlace) {
    this.place = place
  }

  private get cwd(): string {
    return this.place.cwd
  }

  private out(text: string): void {
    ;(this.place.stdout ?? ((line) => process.stdout.write(line)))(text)
  }

  private warn = (line: string): void => {
    ;(this.place.stderr ?? ((text) => process.stderr.write(text)))(line + '\n')
  }

  private get runner(): Runner {
    return this.place.runner ?? mediaRun
  }

  private spawner: Spawner | null = null
  private get hf(): Spawner {
    this.spawner ??= this.place.hyperframes ?? defaultSpawner(this.place.env ?? process.env, this.warn)
    return this.spawner
  }

  /** The scope of the project, opened once. */
  scope(): Promise<Scope> {
    const given = this.place.scope
    this.opened ??= given === undefined ? openScope(this.cwd, { cwd: this.cwd, warn: this.warn, clips: this.place.clips ?? null }) : typeof given === 'function' ? given() : Promise.resolve(given)
    return this.opened
  }

  private writing(scope: Scope): Writing {
    return { scope, runner: this.runner, download: this.place.download ?? download, cwd: this.cwd, gsap: (this.place.env ?? process.env).REELFORGE_GSAP_PATH }
  }

  /** The source of the music of a reel of post `cf` that lasts that many seconds (assets.music):
   * among the brand pack tracks at least that long, always the same one for a post; none, the
   * reel stays silent. The tracks are measured first, so the plans take it synchronously. */
  async scored(cf: string, scope: Scope): Promise<(seconds: Num) => string | null> {
    const folder = scope.brand.music
    const where = folder === null ? null : abs(folder, this.cwd)
    const found = where !== null && pypath.isDir(where) ? readdirSync(where).filter((name) => name.endsWith('.mp3')).map((name) => pypath.join(folder!, name)).sort(pypath.comparePaths) : []
    const lengths: number[] = []
    for (const track of found) lengths.push(await duration(abs(track, this.cwd), this.runner))
    return (seconds) => {
      const wanted = Math.ceil(Number(seconds))
      const tracks = found.filter((_, n) => lengths[n]! >= wanted)
      if (tracks.length) return abs(tracks[crc32(Buffer.from(cf, 'utf8')) % tracks.length]!, this.cwd)
      if (found.length) this.warn(`${cf}: no track in ${folder}, the reel stays silent`)
      return null
    }
  }

  /** The plans of `formats`, with the music of the reel unless `music` is false. */
  private async planned(cf: string, post: PyDict, content: string, out: string, formats: readonly string[], scope: Scope, music: boolean): Promise<plans.PostPlans> {
    const options: plans.PlanOptions = { cwd: this.cwd, out }
    if (!music) options.music = () => null
    else if (formats.includes(REEL)) options.music = await this.scored(cf, scope)
    return plans.of(cf, post, content, formats, scope, options)
  }

  async prepare(cf: string, content: string, out: string, formats: readonly string[], options: PrepareOptions = {}): Promise<void> {
    const opened = await this.scope()
    const scope = options.brand ? withBrand(opened, options.brand) : opened
    const post = composed(cf, scope, content)
    try {
      guard(cf, content, out, scope.config)
    } catch (error) {
      if (error instanceof ReaderTestError) throw new RenderError(error.message)
      throw error
    }
    if (formats.includes(CAROUSEL)) assetsCheck.required(cf, post, content, scope)
    // Before anything is written: a voiceover or a pose that does not fit stops here.
    const planned = await this.planned(cf, post, content, out, formats, scope, options.music !== false)
    const writing = this.writing(scope)
    for (const [format, plan] of [[CAROUSEL, planned.carousel], [REEL, planned.reel], [IMAGE, planned.image]] as const) {
      if (plan === null) continue
      const project = pypath.join(out, cf, format)
      mkdirSync(abs(project, this.cwd), { recursive: true })
      if (format === CAROUSEL) await this.carousel(project, post, plan as compose.CarouselPlan, writing)
      else if (format === IMAGE) await this.image(project, post, plan as compose.ImagePlan, writing)
      else await this.reel(project, post, plan as compose.ReelPlan, writing)
      if (!options.quiet) this.out(project + '\n')
    }
  }

  async carousel(project: string, post: PyDict, plan: compose.CarouselPlan, writing: Writing): Promise<void> {
    await stagedSources(project, post, plan.sources, writing.scope, this.runner, this.cwd)
    copyProjectFiles(project, 'carousel', this.cwd)
    await writeCarousel(project, post, plan, writing)
  }

  async image(project: string, post: PyDict, plan: compose.ImagePlan, writing: Writing): Promise<void> {
    await stagedSources(project, post, plan.sources, writing.scope, this.runner, this.cwd)
    copyProjectFiles(project, 'image', this.cwd)
    writeImage(project, post, plan, writing)
  }

  async reel(project: string, post: PyDict, plan: compose.ReelPlan, writing: Writing): Promise<void> {
    await stagedSources(project, post, plan.sources, writing.scope, this.runner, this.cwd)
    copyProjectFiles(project, 'reel', this.cwd)
    stagedFootage(project, plan.footage, this.cwd)
    if (plan.footage) {
      writeMontage(project, post, stagedSounds(project, plan, writing.scope.brand, this.cwd), writing)
      return
    }
    writeReel(project, post, stagedPatches(project, stagedSounds(project, plan, writing.scope.brand, this.cwd), this.cwd), writing)
  }

  async render(cf: string, content: string, out: string, parts: readonly string[]): Promise<void> {
    const scope = await this.scope()
    const post = composed(cf, scope, content)
    const folder = pypath.join(out, cf)
    const formats = [CAROUSEL, REEL, IMAGE].filter((format) => parts.includes(format))
    const planned = await this.planned(cf, post, content, out, formats, scope, true)
    for (const format of formats) await this.check(pypath.join(folder, format), `${cf}/${format}`)
    if (parts.includes(REEL)) await this.renderReel(pypath.join(folder, REEL), pypath.join(folder, 'reel.mp4'), `${cf}/reel`, planned.reel!)
    if (parts.includes(CAROUSEL)) await this.slides(folder, planned.carousel!, post, paths.postFolder(scope.config, cf, content), scope)
    if (parts.includes(IMAGE)) {
      const image = await this.snapshot(pypath.join(folder, IMAGE), planned.image!)
      move(image, abs(pypath.join(folder, 'image.jpg'), this.cwd))
    }
    if (parts.includes(CAPTION)) {
      mkdirSync(abs(folder, this.cwd), { recursive: true })
      if (!post.has('caption')) throw new PyException('KeyError', "'caption'")
      writeFileSync(abs(pypath.join(folder, 'caption.txt'), this.cwd), py.str(post.get('caption')) + '\n')
    }
    const first = planned.reel && planned.reel.scenes.length ? Number(planned.reel.scenes[0]!.seconds) : null
    handoff.write(cf, post, content, folder, scope, { formats: parts, firstScene: first })
    if (parts.some((part) => part !== CAPTION)) this.checkedAfterRender(cf, folder, scope)
  }

  /** The project's checks after the render on the rendered `folder` of the post: a failing one
   * stops with its output, one that cannot run stops with exit 3. */
  checkedAfterRender(cf: string, folder: string, scope: Scope): void {
    const config = scope.config
    if (!config.after_render_checks.length) return
    const report = checks.afterRender(config.after_render_checks, folder, config.root, this.place.checks ?? checks.spawn)
    if (report.failures.length) throw new RenderError(checks.failureMessage(report, cf))
    // ReelForge prints the message on stderr, then exits 3: the same bytes.
    if (report.unavailable.length) throw new RenderError(checks.unavailableMessage(report, cf), checks.UNAVAILABLE)
  }

  /** The HyperFrames check of the project. */
  check(project: string, label: string): Promise<void> {
    return hfCheck(this.hf, project, label, this.warn, this.cwd)
  }

  async video(project: string, target: string): Promise<void> {
    await hyperframes(this.hf, project, ['render', '--output', target], this.warn, this.cwd)
  }

  /** The reel as MP4, then its level and motion checks; stops on what they find. */
  async renderReel(project: string, target: string, label: string, plan: compose.ReelPlan): Promise<void> {
    await this.video(project, target)
    const found = await reelChecks.problems(abs(target, this.cwd), reelChecks.facts(plan), this.place.probe ?? FFMPEG)
    if (found.length) throw new RenderError(`${label}: ` + found.join('\n'))
  }

  /** Captures `times` of the project in `output` and turns the PNGs into JPEGs, in frame order. */
  private async captureStills(project: string, output: string, times: string): Promise<string[]> {
    await hyperframes(this.hf, project, ['snapshot', '--at', times, '--no-end', '--output', output], this.warn, this.cwd)
    const folder = abs(output, this.cwd)
    const images: string[] = []
    for (const png of frames(folder, '.png')) {
      const image = png.slice(0, -'.png'.length) + '.jpg'
      await jpeg(png, image, this.runner)
      images.push(image)
    }
    return images
  }

  /** The slides of the carousel as JPEG, in their order, captured halfway through each; an
   * animated slide is rendered from its own project as MP4. */
  async renderSlides(project: string, plan: compose.CarouselPlan): Promise<string[]> {
    const times = plan.slides.map((slide) => g(Number(slide.start) + Number(slide.seconds) / 2)).join(',')
    const output = pypath.join(project, '.hyperframes/slides')
    for (const previous of frames(abs(output, this.cwd), '')) unlinkSync(previous)
    const images = await this.captureStills(project, output, times)
    for (const [index, planned] of plan.slides.entries()) {
      const animated = pypath.join(project, ANIMATED, String(planned.number))
      if (index < images.length && pypath.isFile(abs(pypath.join(animated, 'index.html'), this.cwd))) {
        const video = pypath.resolve(pypath.join(output, `slide-${planned.number}.mp4`), this.cwd)
        await hyperframes(this.hf, animated, ['render', '--output', video], this.warn, this.cwd)
        images[index] = video
      }
    }
    return images
  }

  /** The standalone image as one JPEG, captured halfway through its frame. */
  async snapshot(project: string, plan: compose.ImagePlan): Promise<string> {
    const screenshots = pypath.join(pypath.resolve(project, this.cwd), '.hyperframes/image')
    for (const previous of frames(screenshots, '.png')) unlinkSync(previous)
    const images = await this.captureStills(project, screenshots, g(Number(plan.seconds) / 2))
    if (images.length !== 1) throw new RenderError(`${project}: expected one image snapshot, found ${images.length}`)
    return images[0]!
  }

  /** The key of each slide of the carousel (render.slide_keys). */
  slideKeys(post: PyDict, source: string, plan: compose.CarouselPlan, scope: Scope): string[] {
    const base = this.place.slideBase ? this.place.slideBase(source, scope) : delivery.slideFingerprint(source, scope, this)
    const shared = new Map([...post].filter(([key]) => !UNDRAWN.includes(key) && !SLIDE_LISTS.includes(key)))
    return plan.slides.map((slide) => {
      const data = new Map<string, py.Py>([
        ['base', base],
        ['renderer', RENDERER_TYPE],
        ['post', shared],
        ['slide', slide.slide],
        ['block', slide.block],
        ['number', BigInt(slide.number)],
        ['total', compose.carouselTotal(plan)],
        ['start', slide.start],
        ['seconds', slide.seconds],
      ])
      const text = this.place.slideText ? this.place.slideText(sortedDumps(data)) : sortedDumps(data)
      return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 24)
    })
  }

  /** The slides of the carousel in place of the previous ones (post-1.jpg, …, an animated one as
   * post-N.mp4); with the post and its folder each is cached under its key in carousel/.slides/,
   * and only the slides not there are taken. */
  async slides(folder: string, plan: compose.CarouselPlan, post: PyDict | null = null, source: string | null = null, scope: Scope | null = null): Promise<void> {
    const where = abs(folder, this.cwd)
    const project = pypath.join(folder, CAROUSEL)
    if (post === null || source === null || scope === null) {
      const images = await this.renderSlides(project, plan)
      clearSlides(where)
      for (const [n, image] of images.entries()) move(image, join(where, `post-${n + 1}${suffixOf(image)}`))
      return
    }
    const keys = this.slideKeys(post, source, plan, scope)
    const cache = join(where, CAROUSEL, delivery.SLIDE_CACHE)
    const cached = (key: string): string | null => {
      if (!pypath.isDir(cache)) return null
      const name = readdirSync(cache).find((file) => file.startsWith(`${key}.`) && pypath.isFile(join(cache, file)))
      return name === undefined ? null : join(cache, name)
    }
    const missing = plan.slides.map((slide, n) => [slide, keys[n]!] as const).filter(([, key]) => cached(key) === null)
    if (missing.length) {
      const images = await this.renderSlides(project, { ...plan, slides: missing.map(([slide]) => slide) })
      if (images.length !== missing.length) {
        rmSync(cache, { recursive: true, force: true })
        await this.slides(folder, plan)
        return
      }
      mkdirSync(cache, { recursive: true })
      for (const [n, [, key]] of missing.entries()) move(images[n]!, join(cache, `${key}${suffixOf(images[n]!)}`))
    }
    clearSlides(where)
    for (const [n, key] of keys.entries()) {
      const image = cached(key)
      if (image) copyFileSync(image, join(where, `post-${n + 1}${image.slice(image.lastIndexOf('.'))}`))
    }
    if (pypath.isDir(cache)) {
      for (const name of readdirSync(cache)) {
        const stem = name.includes('.', 1) ? name.slice(0, name.lastIndexOf('.')) : name
        if (!keys.includes(stem)) rmSync(join(cache, name), { recursive: true, force: true })
      }
    }
  }

  /** A still of one model of the brand pack with `controls`, centred on a transparent square:
   * the page goes into `project` with the staged models, and the PNG is returned. */
  async threePreview(project: string, model: string, controls: PyDict): Promise<string> {
    const scope = await this.scope()
    writePreview(project, model, controls, this.writing(scope))
    const output = pypath.join(project, '.hyperframes/preview')
    await hyperframes(this.hf, project, ['snapshot', '--at', '0.5', '--no-end', '--output', output], this.warn, this.cwd)
    const found = frames(abs(output, this.cwd), '.png').map((path) => pypath.join(output, pypath.name(path)))
    if (!found.length) throw new RenderError(`${project}: HyperFrames wrote no preview`)
    return found[0]!
  }

  /** The audio facts of a project made without a Scene Plan. */
  audio(project: string): reelChecks.ReelFacts {
    const music = pypath.join(project, MUSIC_ASSET)
    return { music: pypath.isFile(abs(music, this.cwd)) ? music : null, voiced: pypath.isFile(abs(pypath.join(project, VOICE_ASSET), this.cwd)) }
  }
}

/** sorted(folder.glob("frame-*<suffix>")) */
function frames(folder: string, suffix: string): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter((name) => name.startsWith('frame-') && name.endsWith(suffix))
    .map((name) => join(folder, name))
    .sort(pypath.comparePaths)
}

const suffixOf = (image: string): string => (image.toLowerCase().endsWith('.mp4') ? '.mp4' : '.jpg')

/** shutil.move between two files. */
function move(source: string, target: string): void {
  try {
    renameSync(source, target)
  } catch {
    copyFileSync(source, target)
    unlinkSync(source)
  }
}

/** Removes the slides of the previous render (post-*.jpg, post-*.mp4). */
export function clearSlides(folder: string): void {
  if (!existsSync(folder)) return
  for (const name of readdirSync(folder)) if (name.startsWith('post-') && (name.endsWith('.jpg') || name.endsWith('.mp4'))) unlinkSync(join(folder, name))
}
