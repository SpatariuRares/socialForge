// ReelForge's tests of the presenter track step, its file and the voiceover it reads
// (tests/test_presenter_track_format.py, the step-level tests of test_pose_track.py,
// test_presenter_track.py and test_voiceover.py), on a temporary project. The render-side tests
// of those files (render, fill, the Scene Plan) are not here: the render is not part of this
// package.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { brand, config, type Brand, type Config } from '../../src/project/index.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { MediaGenError } from '../../src/images/errors.ts'
import { poses } from '../../src/reel/pose-track.ts'
import * as presenterTrack from '../../src/reel/presenter-track.ts'
import { presenterTrack as step } from '../../src/reel/visemes.ts'
import { found as voiceoverOf } from '../../src/reel/voiceover.ts'

const VISEMES = ['closed', 'small', 'open', 'wide', 'round', 'fv']
const TALKING = ['spiega', 'indica', 'pensa', 'ciao']
const EXPLAINER = {
  format: 'explainer',
  name: 'Il faro',
  hook: 'Perché il faro gira? Tre risposte brevi. 💡',
  slides: [
    { tag: 'Luce', title: 'Si vede da lontano', text: 'Un fascio stretto arriva.', pose: 'spiega' },
    { tag: 'Ritmo', title: 'Ogni faro ha il suo', text: 'Le pause dicono quale.', pose: 'indica' },
  ],
}
// The voiceover of the pose tests: the cover until 1 s, spiega until 9 s, indica until 14 s.
const STARTS = [0, 1.0, 9.0]
const LENGTH = 14.0
const WORDS = [1.2, 1.9, 2.6, 3.1, 3.7, 4.4, 5.0, 5.8, 6.3, 7.1, 7.9, 8.6]
const LATER = [9.2, 9.9, 10.8, 11.4, 12.1, 12.9, 13.5]

let root: string
let voices: string

function write(path: string, data: string | Buffer): void {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), data)
}

/** A silent mono 16-bit WAV of `seconds` at `rate`. */
function wav(seconds: number, rate = 8000): Buffer {
  const frames = Math.round(seconds * rate)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + frames * 2, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(frames * 2, 40)
  return Buffer.concat([head, Buffer.alloc(frames * 2)])
}

function timings(starts: number[], length: number, words: number[][] | null): string {
  const ends = [...starts.slice(1).map((start) => start - 0.3), length - 0.3]
  return JSON.stringify(
    starts.map((start, i) => ({
      n: i + 1,
      text: `Frase ${i + 1}.`,
      start,
      end: Math.round(ends[i]! * 1000) / 1000,
      ...(words ? { words: words[i]!.map((at, k) => ({ word: `w${k}`, start: at, end: at + 0.4 })) } : {}),
    })),
  )
}

/** The test project: a brand pack whose presenter has the talking poses `talking`. */
function project(talking: string[] | null = TALKING): void {
  write('reelforge.toml', '[folders]\ncontent = "content"\nrenders = "out"\nexamples = "examples"\nbrand = "brand"\n\n[states]\ndrafts = "drafts"\napproved = "approved"\npublished = "published"\n\n[page]\ntype = "educational"\nlanguage = "it"\n')
  let toml = '[identity]\nname = "Base"\n\n[style]\ntokens = "brand/tokens.css"\n\n[style.fonts.display]\nfamily = "D"\nfile = "brand/d.woff2"\nweight = "700"\n\n[style.fonts.body]\nfamily = "B"\nfile = "brand/b.woff2"\nweight = "400"\n'
  toml += '\n[presenter]\nfolder = "brand/presenter"\nbase_outfit = "base"\nposes = ["presenta", "ciao", "spiega", "indica", "pensa", "festeggia"]\nexpressions = [["sorpresa", "sorride", "perplessa", "decisa", "ride", "boh"]]\n\n[presenter.roles]\ngreet = "ciao"\ncelebrate = "festeggia"\n'
  if (talking) toml += `\n[presenter.talking]\nbase = [${talking.map((pose) => `"${pose}"`).join(', ')}]\n`
  write('brand/brand.toml', toml)
  const pixel = Buffer.from('89504e470d0a1a0a0000000d4948445200000004000000060806000000', 'hex')
  for (const pose of ['presenta', 'ciao', 'spiega', 'indica', 'pensa', 'festeggia']) write(`brand/presenter/base/${pose}.png`, pixel)
  for (const pose of talking ?? []) {
    const mouths = Object.fromEntries(VISEMES.map((v) => [v, { file: `mouths/${pose}/${v}.png`, x: 1, y: 1, w: 2, h: 1 }]))
    write(`brand/presenter/base/mouth-fit-${pose}.json`, JSON.stringify({ pose, mouths }))
  }
  write('content/drafts/faro/copy.json', JSON.stringify(EXPLAINER))
}

function loaded(): [Config, Brand] {
  const found = config.load(root)
  return [found, brand.load(found.brand, found.root, () => {})]
}

function speak(words: boolean): void {
  write('content/drafts/faro/voices/voice.wav', wav(LENGTH))
  write('content/drafts/faro/voices/timings.json', timings(STARTS, LENGTH, words ? [[], WORDS, LATER] : null))
}

/** The presenter track step, as the command line runs it; the pose track it wrote. */
function stepped(): Array<[number, string]> {
  const [found, pack] = loaded()
  const file = step(found, pack, 'faro', found.content)
  return JSON.parse(readFileSync(file, 'utf8')).poses
}

function stops(run: () => unknown): string {
  try {
    run()
  } catch (error) {
    if (error instanceof MediaGenError) return error.message
    throw error
  }
  throw new Error('it did not stop')
}

const pairs = <T>(items: T[]): Array<[T, T]> => items.slice(1).map((item, i) => [items[i]!, item])
const round2 = (x: number): number => Math.round(x * 100) / 100

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-track-')))
  voices = join(root, 'content/drafts/faro/voices')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('FormatTest', () => {
  const TRACK = presenterTrack.track({
    mouthRate: 15n,
    lead: 0.03,
    visemes: ['rest', 'closed', 'open', 'wide'],
    bobRate: 15n,
    bob: [0.0, 0.0, 0.42, 0.61],
    blinkDuration: 0.11,
    blinks: [1.9, 5.32],
    poses: [
      [3.5, 'indica'],
      [6.1, 'pensa'],
    ],
  })
  const WRITTEN =
    '{"version":1,"mouth":{"rate":15,"lead":0.03,"visemes":["rest","closed","open","wide"]},' +
    '"bob":{"rate":15,"envelope":[0.0,0.0,0.42,0.61]},' +
    '"poses":[[3.5,"indica"],[6.1,"pensa"]],' +
    '"blink":{"duration":0.11,"times":[1.9,5.32]}}\n'
  // As read back: the rates are floats.
  const READ = { ...TRACK, mouthRate: 15, bobRate: 15 }
  let pack: Brand
  let file: string

  beforeEach(() => {
    project()
    pack = loaded()[1]
    write('content/drafts/faro/voices/voice.wav', wav(9.8))
    write('content/drafts/faro/voices/timings.json', timings([0, 2.5, 6.25], 9.8, null))
    file = join(voices, presenterTrack.FILE)
  })

  function written(text: string): void {
    writeFileSync(file, text)
    const newer = statSync(join(voices, 'voice.wav')).mtimeMs / 1000 + 10
    utimesSync(file, newer, newer)
  }

  it('test_writing_then_reading_gives_the_same_track', () => {
    presenterTrack.write(voices, TRACK)
    expect(presenterTrack.read(pack, 'faro', voices)).toEqual(READ)
  })
  it('test_the_file_is_written_as_before', () => {
    expect(readFileSync(presenterTrack.write(voices, TRACK), 'utf8')).toBe(WRITTEN)
  })
  it('test_a_track_of_before_reads_unchanged', () => {
    written(WRITTEN)
    expect(presenterTrack.read(pack, 'faro', voices)).toEqual(READ)
  })
  it('test_a_track_without_poses_and_blinks_reads_without_them', () => {
    written('{"version": 1, "mouth": {"rate": 15, "lead": 0.03, "visemes": ["rest", "open"]}, "bob": {"rate": 15, "envelope": [0, 0.5]}}')
    expect(presenterTrack.read(pack, 'faro', voices)).toEqual(presenterTrack.track({ mouthRate: 15, lead: 0.03, visemes: ['rest', 'open'], bobRate: 15, bob: [0.0, 0.5] }))
  })
  it('test_no_file_no_track', () => {
    expect(presenterTrack.read(pack, 'faro', voices)).toBeNull()
  })
  it('test_an_unknown_version_is_refused_with_the_message_of_before', () => {
    written(JSON.stringify({ version: 9 }))
    expect(stops(() => presenterTrack.read(pack, 'faro', voices))).toBe(`faro: ${file} is not a presenter track (version 9, not 1): run \`reelforge presenter-track faro\``)
  })
})

describe('PoseTrackTest', () => {
  it('test_with_word_timings_the_pose_changes_land_on_word_starts_2_to_4_seconds_apart', () => {
    project()
    speak(true)
    const found = stepped()
    expect(found.length).toBeGreaterThan(0)
    const starts = new Set([...WORDS, ...LATER].map((at) => round2(at - 0.1)))
    const scenes: Array<[string, number, number]> = [
      ['spiega', 1.0, 9.0],
      ['indica', 9.0, 14.0],
    ]
    for (const [own, start, end] of scenes) {
      const inside = found.filter(([at]) => start < at && at < end)
      expect(inside.length).toBeGreaterThan(0)
      const times = [start, ...inside.map(([at]) => at), end]
      for (const [before, after] of pairs(times)) expect(round2(after - before)).toBeGreaterThanOrEqual(2)
      for (const [before, after] of pairs(times.slice(0, -1))) expect(round2(after - before)).toBeLessThanOrEqual(4)
      for (const [at, pose] of inside) {
        expect(starts.has(at)).toBe(true)
        expect(['spiega', 'indica', 'pensa']).toContain(pose)
      }
      const names = [own, ...inside.map(([, pose]) => pose)]
      expect(pairs(names).every(([a, b]) => a !== b)).toBe(true)
    }
    expect(found.filter(([at]) => at < 1.0)).toEqual([])
  })

  it('test_a_stretch_without_words_still_changes_pose_every_2_to_4_seconds', () => {
    project()
    speak(true)
    const file = join(voices, 'timings.json')
    const blocks = JSON.parse(readFileSync(file, 'utf8'))
    blocks[1].words = [
      ['a', 1.2],
      ['b', 7.1],
    ].map(([word, at]) => ({ word, start: at, end: (at as number) + 0.4 }))
    writeFileSync(file, JSON.stringify(blocks))
    const [found, pack] = loaded()
    const inside = poses(found, pack, 'faro', found.content)
      .map(([at]) => at)
      .filter((at) => 1.0 < at && at < 9.0)
    for (const [before, after] of pairs([1.0, ...inside])) {
      expect(round2(after - before)).toBeGreaterThanOrEqual(2)
      expect(round2(after - before)).toBeLessThanOrEqual(4)
    }
    expect(inside).toContain(7.0)
  })

  it('test_without_word_timings_the_pose_changes_are_evenly_spaced', () => {
    project()
    speak(false)
    const found = stepped()
    expect(found.map(([at]) => at)).toEqual([3.67, 6.33, 11.5])
    expect(found.every(([, pose]) => ['spiega', 'indica', 'pensa'].includes(pose))).toBe(true)
  })

  it('test_the_track_step_gives_the_same_pose_track_every_time', () => {
    project()
    speak(true)
    const first = stepped()
    const before = readFileSync(join(voices, presenterTrack.FILE))
    expect(stepped()).toEqual(first)
    expect(readFileSync(join(voices, presenterTrack.FILE)).equals(before)).toBe(true)
  })

  it('test_without_other_talking_poses_the_pose_track_is_empty', () => {
    project(null)
    speak(true)
    expect(stepped()).toEqual([])
    rmSync(join(root, 'brand'), { recursive: true })
    project(['spiega', 'ciao'])
    expect(stepped()).toEqual([])
  })

  it('test_malformed_word_timings_stop_the_step_with_one_line', () => {
    project()
    speak(true)
    const file = join(voices, 'timings.json')
    const blocks = JSON.parse(readFileSync(file, 'utf8'))
    blocks[1].words = [{ word: 'luce', start: 'uno' }]
    writeFileSync(file, JSON.stringify(blocks))
    const message = stops(stepped)
    expect(message).toContain('timings.json: block 2')
    expect(message).not.toContain('\n')
  })
})

describe('PresenterTrackTest', () => {
  it('test_the_track_step_gives_the_same_track_every_time', () => {
    project()
    speak(true)
    stepped()
    const first = readFileSync(join(voices, presenterTrack.FILE))
    stepped()
    expect(readFileSync(join(voices, presenterTrack.FILE)).equals(first)).toBe(true)
  })

  it('test_the_track_step_stops_without_a_voiceover', () => {
    project()
    const message = stops(stepped)
    expect(message).toBe(`faro: no ${join(voices, 'voice.wav')}, the presenter track needs the Voiceover (the \`voice\` skill)`)
  })

  for (const [name, source] of [
    ['test_a_track_older_than_voice_wav_stops_render', 'voice.wav'],
    ['test_a_track_older_than_timings_json_stops_render', 'timings.json'],
  ] as const) {
    it(name, () => {
      project()
      speak(true)
      stepped()
      const later = statSync(join(voices, presenterTrack.FILE)).mtimeMs / 1000 + 10
      utimesSync(join(voices, source), later, later)
      const message = stops(() => presenterTrack.read(loaded()[1], 'faro', voices))
      expect(message).toBe(`faro: ${join(voices, presenterTrack.FILE)} is older than ${source}: run \`reelforge presenter-track faro\` again`)
    })
  }

  it('test_a_malformed_track_stops_render_with_one_line', () => {
    project()
    speak(true)
    const file = join(voices, presenterTrack.FILE)
    const cases = ['{', '[]', '{"version": 1}', '{"version": 1, "mouth": {"rate": 0, "lead": 0, "visemes": []}, "bob": {"rate": 15, "envelope": []}}', '{"version": 1, "mouth": {"rate": 15, "lead": 0, "visemes": ["sing"]}, "bob": {"rate": 15, "envelope": []}}', '{"version": 1, "mouth": {"rate": 15, "lead": 0, "visemes": []}, "bob": {"rate": 15, "envelope": []}, "poses": [[2, "a"], [1, "b"]]}', '{"version": 1, "mouth": {"rate": 15, "lead": 0, "visemes": []}, "bob": {"rate": 15, "envelope": []}, "blink": {"duration": 0, "times": []}}']
    for (const text of cases) {
      writeFileSync(file, text)
      const later = statSync(join(voices, 'voice.wav')).mtimeMs / 1000 + 10
      utimesSync(file, later, later)
      const message = stops(() => presenterTrack.read(loaded()[1], 'faro', voices))
      expect(message.startsWith(`faro: ${file} is not a presenter track`), text).toBe(true)
      expect(message).not.toContain('\n')
    }
  })
})

describe('VoiceoverTest', () => {
  const voiced = (starts = [0, 2.5, 6.25]): void => {
    write('content/drafts/faro/voices/voice.wav', wav(9.8))
    write('content/drafts/faro/voices/timings.json', timings(starts, 9.8, null))
  }
  const voiceover = (): unknown => {
    const [found, pack] = loaded()
    return voiceoverOf(found, pack, 'faro', found.content, 4)
  }

  it('test_one_file_of_the_voiceover_without_the_other_stops_naming_the_missing_one', () => {
    for (const missing of ['timings.json', 'voice.wav']) {
      project()
      voiced()
      rmSync(join(voices, missing))
      const message = stops(voiceover)
      expect(message).toContain(missing)
      expect(message).toContain('voiceover')
      expect(message).not.toContain('\n')
    }
  })

  it('test_more_script_blocks_than_scenes_stops_before_writing_with_both_counts', () => {
    project()
    voiced([0, 1.5, 3, 4.5, 6])
    const message = stops(voiceover)
    expect(message.startsWith('faro: ')).toBe(true)
    expect(message).toMatch(/\b5 blocks\b/)
    expect(message).toMatch(/\b4 scenes\b/)
  })

  it('test_a_malformed_voiceover_stops_with_one_line_naming_the_file', () => {
    const cases: Array<[string, string, string]> = [
      ['voice.wav', 'not a wav', 'not a WAV'],
      ['timings.json', '[{', 'not JSON'],
      ['timings.json', '{"start": 0}', 'list'],
      ['timings.json', '[{"start": 0}, {"n": 2}]', 'block 2'],
      ['timings.json', '[{"start": "zero"}]', 'block 1'],
      ['timings.json', '[{"start": 0}, {"start": 2.5}, {"start": 2.5}]', 'block 3'],
      ['timings.json', '[{"start": 0}, {"start": 9.8}]', 'block 2'],
      ['timings.json', '[]', 'no block'],
    ]
    for (const [name, data, problem] of cases) {
      project()
      voiced()
      writeFileSync(join(voices, name), data)
      const message = stops(voiceover)
      expect(message).toContain(join(voices, name))
      expect(message).toContain(problem)
      expect(message).not.toContain('\n')
    }
  })

  it('test_the_speech_voice_settings_of_the_brand_pack_may_rename_the_files', () => {
    project()
    write('brand/speech-voice.toml', '[files]\nvoice = "voce"\ntimings = "tempi.json"\n')
    const toml = readFileSync(join(root, 'brand/brand.toml'), 'utf8')
    writeFileSync(join(root, 'brand/brand.toml'), toml.replace('[presenter]', '[knowledge]\nspeech_voice = "brand/speech-voice.toml"\n\n[presenter]'))
    write('content/drafts/faro/voices/voce.wav', wav(9.8))
    write('content/drafts/faro/voices/tempi.json', timings([0, 2.5, 6.25], 9.8, null))
    expect(voiceover()).toEqual({ wav: join(voices, 'voce.wav'), seconds: 9.8, starts: [0, 2.5, 6.25] })
  })
})

describe('the talking data of a scene, from packages/assets-read', () => {
  it('stops with MediaGenError and the same line', () => {
    write('presenter/base/spiega.png', Buffer.alloc(0))
    write('presenter/base/mouth-fit-spiega.json', '[]')
    const presenter = { folder: join(root, 'presenter'), base_outfit: 'base', poses: ['spiega'], expression_sheets: [], roles: new Map(), talking: new Map([['base', ['spiega']]]) }
    const pack = { presenter } as unknown as Brand
    const found = presenterTrack.track({ mouthRate: 10n, lead: 0, visemes: ['rest'], bobRate: 10n, bob: [0] })
    const said = stops(() => presenterTrack.talkingScene(pack, new Map(), new Map([['pose', 'spiega']]), 0, 1, found, root))
    expect(said).toBe(`${join(root, 'presenter/base/mouth-fit-spiega.json')}: not a mouth fit file (list indices must be integers or slices, not str): cut it again with \`reelforge mouths\``)
  })
})
