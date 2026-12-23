// Every case of contracts/media-gen/golden/: the command cases through main() on a temporary copy
// of their project, with the fakes ReelForge ran against (codex, agy and magick in bin/, scripted
// HTTP replies), the library cases through the functions. Text files, images, the takes the
// Speech Providers answered and the requests match byte for byte; what ffmpeg writes (voice.wav,
// voice.mp3, line-N.wav and the padded takes inside the transcription requests) byte for byte only
// with the ffmpeg of the run, else on its format (contracts/media-gen/README.md).
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { constants, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PyRandom } from '../../src/reel/presenter/index.ts'
import { afterAll, describe, expect, it } from 'vitest'
import type { CommandCase, FileContent, LibraryCases, Reply } from '../../../../contracts/media-gen/golden.ts'
import { main as own } from '../../src/reel/cli.ts'
import { across, evenly, onWords } from '../../src/reel/pose-track.ts'
import { fixedTools } from '../../src/images/tools.ts'
import { envelope, visemes } from '../../src/reel/visemes.ts'
import { ratio } from '../../src/reel/voice/difflib.ts'
import { strHash } from '../../src/reel/voice/pyhash.ts'
import { spoken } from '../../src/reel/voice/speech-providers.ts'
import { words } from '../../src/reel/voice/voice.ts'
import { decode, WaveError } from '../../src/reel/wav.ts'
import { fakeContext, fakeFetch, type Scripted } from '../images/helpers.ts'

// REELFORGE_SHIM=1 (packages/reelforge, npm run test:compat): the same cases through `reelforge`.
const shim = new URL('../../src/cli/compat.ts', import.meta.url).href
const main: typeof own = process.env.REELFORGE_SHIM === '1' ? (await import(shim)).as('media-gen') : own

const GOLDEN = fileURLToPath(new URL('../../../../contracts/media-gen/golden/', import.meta.url))
const PACKAGE = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '')
const SERVER = 'http://127.0.0.1:47011'
const ELEVENLABS = 'https://api.elevenlabs.io'
const library = JSON.parse(readFileSync(join(GOLDEN, 'library.json'), 'utf8')) as LibraryCases
const sameFfmpeg = execFileSync('ffmpeg', ['-version'], { encoding: 'utf8' }).split('\n')[0] === library.ffmpeg
const top = realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-golden-')))
let count = 0
afterAll(() => rmSync(top, { recursive: true, force: true }))

function bytes(content: FileContent): Buffer {
  return typeof content === 'string' ? Buffer.from(content, 'utf8') : readFileSync(join(GOLDEN, content.file))
}

function snapshot(root: string, found = new Map<string, Buffer>(), prefix = ''): Map<string, Buffer> {
  for (const entry of readdirSync(join(root, prefix))) {
    const name = prefix ? `${prefix}/${entry}` : entry
    const path = join(root, name)
    if (statSync(path).isDirectory()) snapshot(root, found, name)
    else found.set(name, readFileSync(path))
  }
  return found
}

/** A WAV as its format and samples, for the files ffmpeg wrote with another ffmpeg. */
function format(data: Buffer): unknown {
  try {
    const wav = decode(data)
    return { channels: wav.channels, width: wav.sampleWidth, rate: wav.rate }
  } catch {
    return null
  }
}

const AUDIO = /\.(wav|mp3)$/

function compareWritten(name: string, found: Buffer, expected: FileContent, root: string, fromFfmpeg: boolean): void {
  if (typeof expected === 'string') {
    expect(found.toString('utf8').replaceAll(root, '<ROOT>').replaceAll(SERVER, '<SERVER>'), name).toBe(expected)
    return
  }
  const wanted = bytes(expected)
  if (fromFfmpeg && !sameFfmpeg) {
    if (name.endsWith('.wav')) expect(format(found), name).toEqual(format(wanted))
    return
  }
  expect(found.equals(wanted), `${name}: the bytes differ`).toBe(true)
}

/** The scripted replies of a server, as the fake fetch serves them. */
function queue(replies: Reply[] | undefined): Scripted[] {
  return (replies ?? []).map((reply) => ({
    status: reply.status,
    type: reply.type,
    body: typeof reply.body === 'string' ? reply.body.replaceAll('<SERVER>', SERVER) : bytes(reply.body),
  }))
}

/** A multipart body without the payload of its file part, for audio another ffmpeg wrote. */
function withoutFile(body: Buffer): string {
  const text = body.toString('latin1')
  return text.replace(/(filename="[^"]*"\r\nContent-Type: [^\r]*\r\n\r\n)[\s\S]*?(\r\n--<BOUNDARY>--)/, '$1<FILE>$2')
}

describe('the command cases of golden/commands.json', () => {
  const cases = JSON.parse(readFileSync(join(GOLDEN, 'commands.json'), 'utf8')) as CommandCase[]
  for (const found of cases) {
    // `voice` is the voice skill's script, not a command of ReelForge's cli.py: not through reelforge.
    const test = process.env.REELFORGE_SHIM === '1' && found.argv[0] === 'voice' ? it.skip : it
    test(`${found.argv.slice(0, found.argv[0] === 'voice' ? 2 : 1).join(' ')}: ${found.case}`, async () => {
      const root = join(top, `case-${++count}`)
      const files: Record<string, FileContent> = { ...library.fakes, ...found.files }
      for (const [name, content] of Object.entries(files)) {
        mkdirSync(dirname(join(root, name)), { recursive: true })
        writeFileSync(join(root, name), typeof content === 'string' ? content.replaceAll('<SERVER>', SERVER) : bytes(content))
      }
      for (const fake of Object.keys(library.fakes)) chmodSync(join(root, fake), 0o755)
      const before = snapshot(root)
      const given = Object.fromEntries(Object.entries(found.env ?? {}).map(([key, value]) => [key, value.replaceAll('<ROOT>', root).replaceAll('<SERVER>', SERVER)]))
      const env = { PATH: `${join(root, 'bin')}:${process.env.PATH}`, HOME: root, ...given }
      const eleven = queue(found.replies?.elevenlabs)
      const local = queue(found.replies?.server)
      const { fetch, sent } = fakeFetch((url) => (url.startsWith(ELEVENLABS + '/') ? eleven : url.startsWith(SERVER + '/') ? local : null))
      let stdout = ''
      let stderr = ''
      const exit = await main(
        found.argv,
        { stdout: (text) => void (stdout += text), stderr: (text) => void (stderr += text) },
        {
          cwd: join(root, found.cwd),
          context: (print) => fakeContext({ env, fetch, print, tools: fixedTools({ codex: join(root, 'bin/codex'), agy: join(root, 'bin/agy') }) }),
        },
      )
      const stable = (text: string): string => text.replaceAll(PACKAGE, '<VOICE>').replaceAll(root, '<ROOT>').replaceAll(SERVER, '<SERVER>')
      expect(stable(stdout), 'stdout').toBe(found.expected.stdout)
      // ReelForge ran on macOS, where a refused connection is errno 61; each system has its own.
      const refused = found.expected.stderr.replace('[Errno 61] Connection refused', `[Errno ${constants.errno.ECONNREFUSED}] Connection refused`)
      expect(stable(stderr), 'stderr').toBe(refused)
      expect(exit, 'exit').toBe(found.expected.exit)
      const after = snapshot(root)
      const written = [...after].filter(([name, data]) => !before.get(name)?.equals(data)).map(([name]) => name)
      expect(written.sort(), 'written').toEqual(Object.keys(found.expected.written).sort())
      const answered = new Set(Object.values(found.replies ?? {}).flatMap((replies) => replies.map((reply) => (typeof reply.body === 'string' ? reply.body : reply.body.file))))
      for (const [name, expected] of Object.entries(found.expected.written)) {
        const fromServer = typeof expected !== 'string' && answered.has(expected.file)
        compareWritten(name, after.get(name)!, expected, root, AUDIO.test(name) && !fromServer && !name.startsWith('take'))
      }
      expect([...before.keys()].filter((name) => !after.has(name)).sort(), 'removed').toEqual(found.expected.removed ?? [])
      expect(sent.length, 'requests').toBe(found.expected.requests.length)
      sent.forEach((request, i) => {
        const wanted = found.expected.requests[i]!
        const url = new URL(request.url)
        expect(url.origin, `request ${i + 1} origin`).toBe(wanted.to === 'elevenlabs' ? ELEVENLABS : SERVER)
        expect(request.method, `request ${i + 1} method`).toBe(wanted.method)
        expect(url.pathname + url.search, `request ${i + 1} path`).toBe(wanted.path)
        const type = request.headers['Content-Type'] ?? ''
        const boundary = /boundary=([0-9a-f]+)/.exec(type)?.[1]
        const headers = Object.fromEntries(
          Object.entries(request.headers)
            .map(([key, value]) => [key.toLowerCase(), boundary ? value.replaceAll(boundary, '<BOUNDARY>') : value])
            .filter(([key]) => ['content-type', 'authorization', 'xi-api-key'].includes(key!)),
        )
        expect(headers, `request ${i + 1} headers`).toEqual(wanted.headers)
        const body = boundary ? Buffer.from(request.body.toString('latin1').replaceAll(boundary, '<BOUNDARY>'), 'latin1') : request.body
        const expected = bytes(wanted.body)
        if (typeof wanted.body === 'string') expect(body.toString('utf8').replaceAll(root, '<ROOT>'), `request ${i + 1} body`).toBe(wanted.body)
        else if (sameFfmpeg) expect(body.equals(expected), `request ${i + 1} body bytes`).toBe(true)
        else expect(withoutFile(body), `request ${i + 1} body`).toBe(withoutFile(expected))
      })
    })
  }
})

describe('the library cases of golden/library.json', () => {
  it('hash(str) with PYTHONHASHSEED=0', () => {
    for (const found of library.hash) expect(strHash(found.text).toString(), JSON.stringify(found.text)).toBe(found.hash)
  })
  it('difflib.SequenceMatcher.ratio', () => {
    for (const found of library.ratio) expect(ratio(found.a, found.b)).toBe(found.ratio)
  })
  it('spoken and words', () => {
    for (const found of library.spoken) expect(spoken(found.text)).toBe(found.spoken)
    for (const found of library.words) expect(words(found.text, new Map(Object.entries(found.same)))).toEqual(found.words)
  })
  it('the pose changes of a scene', () => {
    for (const scene of library.scenes) {
      if (scene.on_words !== null) expect(onWords(scene.start, scene.end, scene.cues, new PyRandom(scene.seed)), JSON.stringify(scene)).toEqual(scene.on_words)
      expect(evenly(scene.start, scene.end)).toEqual(scene.evenly)
    }
    for (const found of library.across) expect(across(found.last, found.fits, found.end)).toBe(found.at)
  })
  it('wave', () => {
    for (const found of library.waves) {
      let result: unknown
      try {
        const wav = decode(bytes(found.file))
        result = { channels: wav.channels, width: wav.sampleWidth, rate: wav.rate, frames: wav.frames }
      } catch (error) {
        if (!(error instanceof WaveError)) throw error
        result = { error: error.message }
      }
      expect(result, found.name).toEqual(found.expected)
    }
  })
  it('the envelope and the visemes', () => {
    for (const found of library.signals) {
      const data = bytes(found.samples)
      const x = new Float64Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.length))
      expect(envelope(x), found.name).toEqual(found.envelope)
      expect(visemes(x), found.name).toEqual(found.visemes)
    }
  })
})
