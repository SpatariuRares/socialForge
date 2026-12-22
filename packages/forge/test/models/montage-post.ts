// A montage post for the tests of every area (ReelForge's tests/test_montage.py `Post`): a
// temporary project with a small brand pack, the post `clip` among the drafts, its footage in
// media/clip/ outside the post folder and its renders folder: copy.json (FOOTAGE becomes the
// footage folder), facts.json, cuts.json, words.json, the insert images, the cut voice and the
// assembled footage. The clips are not real videos: the clip probe of the scope says each lasts 6
// seconds and has its video.
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll } from 'vitest'
import type { ClipProbe } from '../../src/media/montage.ts'
import { composed, openScope, type PyDict, type Scope } from '../../src/models/index.ts'

export const FACT = 'https://www.anthropic.com/news/claude-5-6'
export const FACTS = { research: [{ url: FACT, fact: 'Claude 5.6 is out' }] }
// The spoken words on the cut timeline: «Oh, senti qua: Claude 5.6 è uscito, e Claude dice
// basta.» about 4 seconds.
export const WORDS: Array<[string, number, number]> = [
  ['Oh,', 0.1, 0.3],
  ['senti', 0.4, 0.7],
  ['qua:', 0.75, 1.0],
  ['Claude', 1.2, 1.5],
  ['5.6', 1.55, 1.9],
  ['è', 1.95, 2.0],
  ['uscito,', 2.05, 2.4],
  ['e', 2.5, 2.55],
  ['Claude', 2.6, 2.9],
  ['dice', 2.95, 3.2],
  ['basta.', 3.25, 3.7],
]
export const VOICE_SECONDS = 4.0

const PACK = fileURLToPath(new URL('./fixtures/pack/brand/', import.meta.url))

type Json = unknown

/** The copy.json of a montage, with `fields` in place of the default ones (null removes). */
export function montage(fields: Record<string, Json> = {}): Record<string, Json> {
  const copy: Record<string, Json> = {
    format: 'montage',
    formats: ['reel'],
    name: 'Claude 5.6',
    footage: 'FOOTAGE',
    caption: 'Claude 5.6 è uscito.\n\nLe fonti nel primo commento.',
    cover_at: 1.3,
    opener: { until: 'Claude' },
    inserts: [
      { at: 'Claude#2', seconds: 0.3, image: 'shots/lancio.png', kind: 'panel', zoom: { x: 0.4, y: 0.2, scale: 1.45 }, source: FACT },
      { at: 'dice', seconds: 0.5, image: 'grafica.png', kind: 'card' },
    ],
    ...fields,
  }
  return Object.fromEntries(Object.entries(copy).filter(([, value]) => value !== null))
}

/** A WAV of `seconds`, a faint tone, so the opener has levels to read. */
export function toneWav(path: string, seconds: number, rate = 8000): void {
  mkdirSync(dirname(path), { recursive: true })
  const frames = Math.trunc(seconds * rate)
  const data = Buffer.alloc(frames * 2)
  for (let n = 0; n < frames; n++) data.writeInt16LE(Math.trunc(3000 * Math.sin(n / 7) * (n / frames)), n * 2)
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + data.length, 4)
  header.write('WAVEfmt ', 8)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(rate, 24)
  header.writeUInt32LE(rate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(data.length, 40)
  writeFileSync(path, Buffer.concat([header, data]))
}

/** A project at `root`: reelforge.toml with the folders content, out, examples and brand, and a
 * small brand pack. */
export function project(root: string): void {
  mkdirSync(join(root, 'brand'), { recursive: true })
  for (const name of ['tokens.css', 'display.woff2', 'body.woff2', 'voice.md']) copyFileSync(join(PACK, name), join(root, 'brand', name))
  writeFileSync(
    join(root, 'brand', 'brand.toml'),
    [
      '[identity]',
      'name = "Montage"',
      '',
      '[style]',
      'tokens = "brand/tokens.css"',
      '',
      '[style.fonts.display]',
      'family = "Pack Display"',
      'file = "brand/display.woff2"',
      'weight = "700"',
      '',
      '[style.fonts.body]',
      'family = "Pack Body"',
      'file = "brand/body.woff2"',
      'weight = "400"',
      '',
      '[texts]',
      'hashtags = ["#montage"]',
      'closing = "Seguici."',
      'emoji = true',
      'voice = "voice.md"',
      '',
    ].join('\n'),
  )
  writeFileSync(
    join(root, 'reelforge.toml'),
    ['[folders]', 'content = "content"', 'renders = "out"', 'examples = "examples"', 'brand = "brand"', '', '[states]', 'drafts = "drafts"', 'approved = "approved"', 'published = "published"', '', '[page]', 'type = "educational"', 'language = "it"', ''].join('\n'),
  )
}

let top: string | null = null
let count = 0

function scratch(): string {
  if (top === null) {
    top = realpathSync(mkdtempSync(join(tmpdir(), 'montage-test-')))
    afterAll(() => rmSync(top!, { recursive: true, force: true }))
  }
  return top
}

/** Each clip lasts 6 seconds and has its video. */
export const CLIPS: ClipProbe = { seconds: () => 6.0, hasVideo: () => true }

export class Post {
  readonly root: string
  readonly content: string
  readonly folder: string
  readonly out: string
  readonly footage: string
  readonly assembled: string

  constructor(copy: Record<string, Json> | null = null) {
    this.root = join(scratch(), `post-${++count}`)
    this.content = join(this.root, 'content')
    this.folder = join(this.content, 'drafts', 'clip')
    this.out = join(this.root, 'out')
    this.footage = join(this.root, 'media', 'clip')
    mkdirSync(this.footage, { recursive: true })
    writeFileSync(join(this.footage, 'take.mov'), 'mov')
    project(this.root)
    mkdirSync(this.folder, { recursive: true })
    this.writeCopy(copy ?? montage())
    this.write('facts.json', FACTS)
    this.write('cuts.json', [{ clip: 'take.mov', in: 1.5, out: 5.5 }])
    this.write('words.json', WORDS.map(([word, start, end]) => ({ word, start, end })))
    mkdirSync(join(this.folder, 'shots'))
    writeFileSync(join(this.folder, 'shots/lancio.png'), '\x89PNG')
    writeFileSync(join(this.folder, 'grafica.png'), '\x89PNG')
    toneWav(join(this.folder, 'voices/voice.wav'), VOICE_SECONDS)
    this.assembled = join(this.out, 'clip/montage/footage.mp4')
    mkdirSync(dirname(this.assembled), { recursive: true })
    writeFileSync(this.assembled, 'mp4')
  }

  writeCopy(copy: Record<string, Json>): void {
    this.write('copy.json', copy.footage === 'FOOTAGE' ? { ...copy, footage: this.footage } : copy)
  }

  write(name: string, data: Json): void {
    writeFileSync(join(this.folder, name), typeof data === 'string' ? data : JSON.stringify(data))
  }

  scope(clips: ClipProbe = CLIPS): Promise<Scope> {
    return openScope(this.root, { cwd: this.root, clips, warn: () => {} })
  }

  async composed(): Promise<PyDict> {
    return composed('clip', await this.scope(), this.content)
  }
}
