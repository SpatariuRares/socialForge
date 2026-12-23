/**
 * What the golden cases cannot reach: the seams (no Renderer, no repository hook), the time
 * limits of the project checks and of the hook, an animated slide, the reel timing with a
 * Voiceover, the checks on a rendered reel, and the zip members stamped from the files.
 */

import { readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryProbe } from '../../src/media/index.ts'
import { openScope } from '../../src/models/index.ts'
import { config as configs, pyjson } from '../../src/project/index.ts'
import * as checks from '../../src/content/checks.ts'
import { fileStamp, filesOf, jpegSize, slideProblems, sourceFingerprint } from '../../src/content/delivery.ts'
import * as handoff from '../../src/content/handoff.ts'
import * as hook from '../../src/content/hook.ts'
import { reelTiming } from '../../src/content/plans.ts'
import * as reelChecks from '../../src/content/reel-checks.ts'
import { NO_REPOSITORY } from '../../src/content/states.ts'
import { cli, jpeg, materialize } from './helpers.ts'
import { unzip } from '../reader/unzip.ts'

const CONFIG = `[folders]
content = "content"
renders = "out"
examples = "examples"
brand = "brand"

[states]
drafts = "drafts"
approved = "approved"
published = "published"

[page]
type = "educational"
language = "en"
formats = ["carousel"]
`

const BRAND = `[identity]
name = "Plain"

[style]
tokens = "brand/tokens.css"

[style.fonts.display]
family = "Plain Display"
file = "brand/display.woff2"
weight = "700"

[style.fonts.body]
family = "Plain Body"
file = "brand/body.woff2"
weight = "400"

[texts]
hashtags = ["#plain"]
closing = "See you."
emoji = true
voice = "voice.md"
`

const COPY = JSON.stringify({
  format: 'explainer',
  name: 'Compound interest',
  hook: 'Saving every month? Here is what happens. 📈',
  emoji: '📈',
  reel_seconds: 60,
  caption: 'Saving every month?\n\nDetails inside.',
  slides: ['one', 'two', 'three'].map((n) => ({ tag: `Step ${n}`, title: `Point ${n}`, text: `Short detail ${n} for testing.` })),
})

function project(extra: Record<string, string> = {}, config = CONFIG): string {
  return materialize({
    'reelforge.toml': config,
    'brand/brand.toml': BRAND,
    'brand/voice.md': '# Voice\n',
    'brand/tokens.css': ':root {}\n',
    'brand/display.woff2': 'font',
    'brand/body.woff2': 'font',
    'content/drafts/post/copy.json': COPY,
    'content/approved/.keep': '',
    'content/published/.keep': '',
    'out/.keep': '',
    'examples/.keep': '',
    ...extra,
  })
}

/** A mono 16-bit WAV of `seconds` of silence at 8 kHz. */
function wav(seconds: number): Buffer {
  const rate = 8000
  const data = Buffer.alloc(Math.round(seconds * rate) * 2)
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
  return Buffer.concat([header, data])
}

const roots: string[] = []
const made = (root: string): string => (roots.push(root), root)
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('the seams', () => {
  it('deliver without a Renderer stops when a render is needed', async () => {
    const root = made(project())
    const done = await cli(['deliver', 'post'], root, '', { renderer: undefined })
    expect(done.exit).toBe(1)
    expect(done.stderr).toBe('post: the render is not in forge-content: render the post with reelforge render post, or give a Renderer\n')
  })

  it('deliver without a Renderer reuses an intact render', async () => {
    const root = made(project())
    expect((await cli(['deliver', 'post'], root)).exit).toBe(0)
    const again = await cli(['deliver', 'post'], root, '', { renderer: undefined })
    expect(again).toMatchObject({ exit: 0, stdout: expect.stringContaining('post: delivery ready (render reused)') })
  })

  it.each(['insights.json', 'bloopers.json'])('writing or changing %s keeps the source fingerprint and the render', async (name) => {
    const root = made(project())
    const folder = join(root, 'content/drafts/post')
    const scope = await openScope(root, { cwd: root, warn: () => {} })
    const before = sourceFingerprint(folder, ['carousel'], scope)
    expect((await cli(['deliver', 'post'], root)).exit).toBe(0)
    for (const text of ['{}', '{"sessions": []}']) {
      writeFileSync(join(folder, name), text)
      expect(sourceFingerprint(folder, ['carousel'], scope)).toBe(before)
      expect((await cli(['deliver', 'post'], root)).stdout).toContain('(render reused)')
    }
    writeFileSync(join(folder, 'notes.md'), 'a source')
    expect(sourceFingerprint(folder, ['carousel'], scope)).not.toBe(before)
  })

  it('a move in a repo without a repository hook is not saved', async () => {
    const root = made(project({ 'content/.git/HEAD': 'ref: refs/heads/main\n' }))
    const done = await cli(['approve', 'post'], root, '', { onTransition: undefined })
    expect(done).toEqual({ stdout: '', stderr: `post: moved to approved/, but not saved (${NO_REPOSITORY}): save it by hand\n`, exit: 1 })
  })

  it('the repository hook gets the move', async () => {
    const root = made(project({ 'content/.git/HEAD': '' }))
    const events: unknown[] = []
    const done = await cli(['mark-published', 'post'], root, '', { onTransition: (event) => (events.push(event), null) })
    expect(done).toEqual({ stdout: 'post: moved to published/\n', stderr: '', exit: 0 })
    expect(events).toEqual([
      { cf: 'post', from: 'drafts', to: 'published', verb: 'published', repo: join(root, 'content'), folder: join(root, 'content/published/post'), old: 'drafts/post', new: 'published/post', message: 'post: published' },
    ])
  })
})

describe('[texts] rules', () => {
  const withRules = (rules: string): string => BRAND.replace('voice = "voice.md"\n', `voice = "voice.md"\nrules = [${rules}]\n`)

  it('a Python module stops every command', async () => {
    const root = made(project({ 'brand/brand.toml': withRules('"pack.rules"') }))
    expect(await cli(['check', 'post'], root)).toEqual({ stdout: '', stderr: '[texts] rules pack.rules is Python: convert it to .ts\n', exit: 1 })
  })

  it('a TypeScript module adds its caption problems to check', async () => {
    const rules = "export function captionProblems(caption: string): string[] { return caption.includes('Details') ? ['the caption says Details'] : [] }\n"
    const root = made(project({ 'brand/brand.toml': withRules('"brand/rules.ts"'), 'brand/rules.ts': rules }))
    const done = await cli(['check', 'post'], root)
    expect(done.exit).toBe(1)
    expect(done.stderr).toContain('the caption says Details')
  })

  it('a module without either hook stops', async () => {
    const root = made(project({ 'brand/brand.toml': withRules('"brand/rules.mjs"'), 'brand/rules.mjs': 'export const x = 1\n' }))
    expect((await cli(['check', 'post'], root)).stderr).toBe('[texts] rules «brand/rules.mjs», a module with neither hashtags nor captionProblems\n')
  })
})

describe('time limits', () => {
  it('a project check that does not finish', () => {
    const stuck: checks.Spawn = () => {
      throw new checks.Timeout()
    }
    const report = checks.run([['a'], ['b'], ['c']], 'post', '/tmp', stuck)
    expect(report.unavailable).toEqual(['check did not finish in 15 s (a post)', 'check did not finish in 15 s (b post)', 'check did not finish in 15 s (c post)'])
    const seven = checks.run(Array.from({ length: 7 }, () => ['x']), 'post', '/tmp', stuck)
    expect(seven.unavailable[0]).toBe('check did not finish in 6.42857 s (x post)')
    expect(checks.afterRender([['x']], '/out/post', '/tmp', stuck).unavailable).toEqual(['check did not finish in 120 s (x /out/post)'])
  })

  it('the real spawn stops a command at its limit', () => {
    expect(() => checks.spawn(['sleep', '5'], '/tmp', 0.2)).toThrow(checks.Timeout)
  })

  it('the hook gives up on a check that does not finish', () => {
    const root = made(project())
    const payload = JSON.stringify({ tool_input: { file_path: join(root, 'content/drafts/post/copy.json') } })
    let said = ''
    const code = hook.run(payload, (text) => void (said += text), {
      spawn: () => {
        throw new checks.Timeout()
      },
    })
    expect(code).toBe(hook.BLOCKING)
    expect(said).toBe('post: `forge-content check post` did not finish in 60 seconds\n')
  })
})

describe('slides', () => {
  it('jpegSize reads the frame header', () => {
    expect(jpegSize(jpeg(1080, 1350))).toEqual([1080, 1350])
    expect(jpegSize(Buffer.from('nope'))).toBeNull()
  })

  it('an animated slide is checked by its video size', async () => {
    const root = made(materialize({ 'out/post/post-1.jpg': '', 'out/post/carousel/index.html': '<div id="root" data-width="1080" data-height="1350"></div>' }))
    writeFileSync(join(root, 'out/post/post-1.jpg'), jpeg(1080, 1350))
    writeFileSync(join(root, 'out/post/post-2.mp4'), 'video')
    const sizes = new Map([[join(root, 'out/post/post-2.mp4'), [720, 1280] as [number, number]]])
    expect(await slideProblems(join(root, 'out/post'), 2, null, async (file) => sizes.get(file) ?? null)).toEqual([`carousel: slide 2 is 720×1280, the template is 1080×1350 (${join(root, 'out/post/post-2.mp4')})`])
    expect(await slideProblems(join(root, 'out/post'), 2, null, async () => null)).toEqual([`carousel: slide 2 is not an MP4 video (${join(root, 'out/post/post-2.mp4')})`])
  })

  it('the files of a fingerprint skip the hidden ones and the records', () => {
    const root = made(materialize({ 'a/copy.json': '1', 'a/.hidden': '2', 'a/.cache/x': '3', 'a/publication.json': '4', 'a-b/c': '5', 'a/b/c': '6' }))
    expect(filesOf([join(root, 'a'), join(root, 'a-b'), null])).toEqual([join(root, 'a/b/c'), join(root, 'a/copy.json'), join(root, 'a-b/c')])
  })

  it('a zip member keeps the time and the mode of its file', () => {
    const root = made(materialize({ 'f.txt': 'x' }))
    utimesSync(join(root, 'f.txt'), new Date(2026, 4, 3, 7, 8, 9), new Date(2026, 4, 3, 7, 8, 9))
    expect(fileStamp(join(root, 'f.txt')).date).toEqual([2026, 5, 3, 7, 8, 9])
  })

  it('the delivery zip holds the files of the delivery', async () => {
    const root = made(project())
    const done = await cli(['deliver', 'post', '--json'], root)
    const zip = pyjson.loads(done.stdout) as Map<string, string>
    expect(unzip(zip.get('zip')!).map((member) => member.name)).toEqual(['slides/01.jpg', 'slides/02.jpg', 'slides/03.jpg', 'slides/04.jpg', 'caption.txt', 'preview.html'])
    expect(readFileSync(join(root, 'out/post/delivery/caption.txt'), 'utf8')).toBe('Saving every month?\n\nDetails inside.\n')
  })
})

describe('the reel', () => {
  it('without a Voiceover each scene lasts as its block says', async () => {
    const root = made(project())
    const scope = await openScope(root, { cwd: root })
    const post = (await import('../../src/models/index.ts')).composed('post', scope)
    const timing = reelTiming('post', post, join(root, 'content'), scope)
    expect(timing.voiced).toBe(false)
    expect(timing.scenes[0]).toEqual({ kind: 'cover', start: 0, seconds: 3 })
  })

  it('with a Voiceover the voiced scenes follow its blocks, and the handoff its first one', async () => {
    const root = made(project({ 'content/drafts/post/voices/timings.json': JSON.stringify([{ start: 0 }, { start: 1.5 }, { start: 2.25 }]), 'out/post/.keep': '' }))
    writeFileSync(join(root, 'content/drafts/post/voices/voice.wav'), wav(4))
    const scope = await openScope(root, { cwd: root })
    const post = (await import('../../src/models/index.ts')).composed('post', scope)
    const timing = reelTiming('post', post, join(root, 'content'), scope)
    expect(timing.voiced).toBe(true)
    expect(timing.scenes.slice(0, 3).map((scene) => [scene.start, scene.seconds])).toEqual([[0, 1.5], [1.5, 0.75], [2.25, 1.75]])
    writeFileSync(join(root, 'out/post/reel.mp4'), 'reel')
    const before = process.cwd()
    process.chdir(root)
    try {
      const reel = handoff.inspect('post', join(root, 'content'), join(root, 'out'), scope).get('reel') as Map<string, unknown>
      expect([reel.get('cover_ms'), reel.get('first_scene_seconds')]).toEqual([1200n, 1.5])
    } finally {
      process.chdir(before)
    }
  })

  it('a Voiceover with one file only leaves the cover of the handoff empty', async () => {
    const root = made(project({ 'content/drafts/post/voices/timings.json': '[]', 'out/post/reel.mp4': 'reel' }))
    const scope = await openScope(root, { cwd: root })
    const before = process.cwd()
    process.chdir(root)
    try {
      const item = handoff.inspect('post', join(root, 'content'), join(root, 'out'), scope)
      const reel = item.get('reel') as Map<string, unknown>
      expect([reel.get('cover_ms'), reel.get('first_scene_seconds')]).toEqual([null, null])
    } finally {
      process.chdir(before)
    }
  })

  it('the checks of a rendered reel', async () => {
    const quiet = new MemoryProbe({ audio: false })
    expect(await reelChecks.problems('reel.mp4', { music: null, voiced: false }, quiet)).toEqual([])
    const loud = new MemoryProbe({ corrected: { integrated: -20, peak: 0 } })
    expect(await reelChecks.problems('reel.mp4', reelChecks.facts({ music: { src: 'music.mp3' }, voiceover: {} }), loud)).toEqual([
      'audio off level (reelforge/loudness.py)',
      'audio at -20.0 LUFS, outside -15.0 ± 1.0',
      'peak at 0.0 dBTP, at most -1.0',
    ])
    const slow = new MemoryProbe({ audio: false, pace: { duration: 10, stills: [[2, 6]], beats: [0], quiet: 0 } })
    expect((await reelChecks.problems('reel.mp4', { music: null, voiced: false }, slow))[0]).toBe('too slow (reelforge/motion.py)')
  })
})

void configs
