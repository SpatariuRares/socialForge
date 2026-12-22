// The registry of the media Providers: the defaults, and register(), whose Provider joins the
// registry of packages/project, so reelforge.toml with its name loads, and undo takes it out.
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConfigError, config as projectConfig, registry as projectRegistry } from '../../src/project/index.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '../../src/reel/adapters.ts'
import { IMAGE_PROVIDERS, register, SPEECH_PROVIDERS, TRANSCRIPTION_PROVIDERS, type ImageProvider, type SpeechProvider, type TranscriptionProvider } from '../../src/images/registry.ts'

const PROJECT = `
[folders]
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
`

const image: ImageProvider = {
  kind: 'images',
  name: 'test-images',
  settings: [
    { name: 'url', what: 'the address of the test server', required: true },
    { name: 'style', what: 'the style', required: false },
  ],
  async draw() {
    return new Uint8Array([1, 2, 3])
  },
}
const speech: SpeechProvider = {
  kind: 'speech',
  name: 'test-speech',
  endpoint: '/speak',
  fields: [
    { name: 'model', what: 'the model' },
    { name: 'key_env', what: 'the key', default: null },
  ],
  request: () => ({ url: 'http://test/speak', method: 'POST', headers: {} }),
}
const transcription: TranscriptionProvider = {
  kind: 'transcription',
  name: 'test-transcription',
  endpoint: '/hear',
  fields: [{ name: 'url', what: 'the address', default: null }],
  request: () => ({ url: 'http://test/hear', method: 'POST', headers: {} }),
  text: () => '',
}

let root: string
let undo: Array<() => void>
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-registry-')))
  undo = []
})
afterEach(() => {
  for (const step of undo.reverse()) step()
  rmSync(root, { recursive: true, force: true })
})

const load = (providers: string) => {
  writeFileSync(join(root, 'reelforge.toml'), PROJECT + providers)
  return projectConfig.load(root)
}

describe('the defaults', () => {
  it('are the adapters of the names packages/project knows, in its order', () => {
    expect([...IMAGE_PROVIDERS.keys()]).toEqual(['codex', 'openai-compatible', 'agy'])
    expect([...SPEECH_PROVIDERS.keys()]).toEqual(['elevenlabs', 'openai-compatible'])
    expect([...TRANSCRIPTION_PROVIDERS.keys()]).toEqual(['openai-compatible'])
    for (const kind of ['images', 'speech', 'transcription'] as const) {
      const table = kind === 'images' ? IMAGE_PROVIDERS : kind === 'speech' ? SPEECH_PROVIDERS : TRANSCRIPTION_PROVIDERS
      expect(projectRegistry.names(kind)).toEqual([...table.keys()])
    }
  })
})

describe('register', () => {
  it('an Image Provider joins packages/project: its name loads, its section is required', () => {
    expect(() => load('\n[providers]\nimages = "test-images"\n')).toThrow(ConfigError)
    undo.push(register(image))
    expect(IMAGE_PROVIDERS.get('test-images')).toBe(image)
    expect(projectRegistry.schema('images', 'test-images')).toEqual(image.settings)
    expect(() => load('\n[providers]\nimages = "test-images"\n')).toThrow(/url/)
    const found = load('\n[providers]\nimages = "test-images"\n\n[images.test-images]\nurl = "http://x"\n')
    expect(found.image_providers).toEqual(['test-images'])
    expect(found.image_settings_of.get('test-images')).toEqual({ url: 'http://x', style: null })
  })

  it('a Speech Provider and a Transcription Provider join with the required fields of their sections', () => {
    undo.push(register(speech), register(transcription))
    expect(SPEECH_PROVIDERS.get('test-speech')).toBe(speech)
    expect(TRANSCRIPTION_PROVIDERS.get('test-transcription')).toBe(transcription)
    const found = load('\n[providers]\nspeech = "test-speech"\ntranscription = "test-transcription"\n')
    expect(found.providers.get('speech')).toBe('test-speech')
    expect(found.providers.get('transcription')).toBe('test-transcription')
  })

  it('undo takes it out of both registries', () => {
    const out = register(speech)
    expect(projectRegistry.names('speech')).toContain('test-speech')
    out()
    expect(SPEECH_PROVIDERS.has('test-speech')).toBe(false)
    expect(projectRegistry.names('speech')).not.toContain('test-speech')
    expect(() => load('\n[providers]\nspeech = "test-speech"\n')).toThrow(ConfigError)
  })

  it('a name already registered stops', () => {
    expect(() => register({ ...image, name: 'codex' })).toThrow(/already registered/)
    undo.push(register(image))
    expect(() => register(image)).toThrow(/already registered/)
  })
})
