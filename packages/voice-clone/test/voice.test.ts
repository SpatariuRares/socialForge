import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { run } from '../src/cli.ts'
import type { Engine } from '../src/engine.ts'

const ffmpeg = { skip: spawnSync('ffmpeg', ['-version']).status === 0 ? false : 'needs ffmpeg' }

function fixture(t: TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'voice-clone-'))
  t.after(() => rmSync(cwd, { force: true, recursive: true }))
  const calls: Parameters<Engine>[0][] = []
  const home = join(cwd, 'data')
  const cli = (...args: string[]) => run(args, { cwd, home, engine: r => { calls.push(r) } })
  return { cli, calls, cwd, home }
}

// PCM test frames exercise decoding and trimming without voice data or a model.
function recording(path: string, silent = false) {
  const frames = Buffer.alloc(8000 * 4 * 2)
  if (!silent) {
    for (let i = 0; i < frames.length; i += 32) frames.writeInt16LE(4096, i)
  }
  const made = spawnSync('ffmpeg', [
    '-v', 'error', '-f', 's16le', '-ar', '8000', '-ac', '1', '-i', 'pipe:0', path,
  ], { input: frames })
  assert.equal(made.status, 0, made.stderr.toString())
}

test('setup is explicit and help is offline', t => {
  const { cli, calls } = fixture(t)
  assert.match(cli('--help'), /prepare/)
  assert.throws(() => cli('speak', 'Ciao'), /Missing profile/)
  assert.deepEqual(calls, [])
  cli('setup')
  assert.deepEqual(calls, [{ command: 'setup' }])
})

test('rejects invalid names, clip boundaries and transcripts before reading files', t => {
  const { cli, calls, home } = fixture(t)
  assert.throws(() => cli('prepare', '--profile', '../elsewhere', 'a', '0', '4', 'b'), /Invalid profile/)
  for (const [a, b] of [['1', '1'], ['4', '3'], ['0', 'Infinity'], ['0', 'abc'], ['0', '0.2'], ['0', '31']] as const) {
    assert.throws(() => cli('prepare', 'missing', a, b, 'b'), /seconds/)
  }
  assert.throws(() => cli('prepare', 'missing', '0', '5', ' '), /transcript/)
  assert.throws(() => cli('prepare', 'missing', '0', '5'), /prepare/)
  assert.equal(existsSync(home), false)
  assert.deepEqual(calls, [])
})

test('combines both clips in order, preserves inputs and passes a matching prompt to the engine', ffmpeg, t => {
  const { cli, calls, home, cwd } = fixture(t)
  const a = join(cwd, 'one file.wav')
  const b = join(cwd, 'two.wav')
  recording(a)
  recording(b)
  const original = readFileSync(a)
  const args = ['prepare', '--clean', 'one file.wav', '1', '3', 'Uno.', 'two.wav', '0', '1.5', 'Due.']
  const profile = cli(...args)
  assert.equal(profile, join(home, 'profiles', 'default'))
  const reference = join(profile, 'reference.wav')
  const wav = readFileSync(reference)
  assert.equal(wav.readUInt16LE(22), 1)
  assert.equal(wav.readUInt32LE(24), 16000)
  assert.equal(wav.readUInt16LE(34), 16)
  assert.equal(wav.readUInt32LE(wav.indexOf('data') + 4), 3.5 * 16000 * 2)
  assert.equal(readFileSync(join(profile, 'transcript.txt'), 'utf8'), 'Uno. Due.\n')
  assert.throws(() => cli(...args), /already exists/)
  assert.throws(() => cli('speak', 'Ciao', '--out', 'one file.wav'), /already exists/)
  assert.throws(() => cli('speak', 'Ciao', '--out', 'out.mp3'), /wav/)
  assert.throws(() => cli('speak', 'Ciao', '--seed', '4.5'), /seed/)
  assert.throws(() => cli('speak', ' '), /text/)
  assert.throws(() => cli('speak', 'a'.repeat(301)), /text/)
  assert.deepEqual(readFileSync(a), original)
  assert.deepEqual(calls, [])
  const text = "È una prova. L'audio resta qui!"
  const output = cli('speak', text, '--out', 'demo.wav', '--seed', '9')
  assert.equal(output, join(cwd, 'demo.wav'))
  assert.deepEqual(calls[0], { command: 'speak', text, reference, prompt: 'Uno. Due.', seed: 9, output })
  const other = cli('speak', text, '--reference-only')
  assert.equal(other.startsWith(join(home, 'takes')), true)
  assert.deepEqual(calls[1], { command: 'speak', text, reference, prompt: undefined, seed: 42, output: other })
})

test('silence, missing audio and out-of-range cuts leave no partial profile', ffmpeg, t => {
  const { cli, home, cwd } = fixture(t)
  recording(join(cwd, 'silence.wav'), true)
  assert.throws(() => cli('prepare', 'silence.wav', '0', '3.5', 'Test'), /silent/)
  assert.throws(() => cli('prepare', 'silence.wav', '1', '6', 'Test'), /past/)
  assert.throws(() => cli('prepare', 'unknown.wav', '0', '4', 'Test'))
  assert.equal(existsSync(join(home, 'profiles', 'default')), false)
})

test('the headless worker reads unnamed MP4/M4A uploads and can reimport the same PCM with no second filter pass', ffmpeg, t => {
  const { cwd, home } = fixture(t)
  const worker = (job: object) => spawnSync(process.execPath, ['--import', 'tsx', 'src/worker.ts', cwd], {
    input: JSON.stringify(job), env: { ...process.env, VOICE_CLONE_HOME: home },
  })
  const clip = { start: 0, end: 3, transcript: 'Fixture' }
  recording(join(cwd, 'upload.m4a'))
  writeFileSync(join(cwd, '0'), readFileSync(join(cwd, 'upload.m4a')))
  const first = worker({ operation: 'prepare', clips: [clip], clean: false })
  assert.equal(first.status, 0, first.stderr.toString())
  const output = join(cwd, 'result')
  const original = readFileSync(join(output, 'reference.wav'))
  assert.equal(readFileSync(join(output, 'transcript.txt'), 'utf8'), 'Fixture\n')
  rmSync(output, { recursive: true })
  writeFileSync(join(cwd, '0'), original)
  const second = worker({ operation: 'prepare', clips: [{ ...clip, prepared: true }], clean: false })
  assert.equal(second.status, 0, second.stderr.toString())
  assert.deepEqual(readFileSync(join(output, 'reference.wav')), original)
  assert.equal(existsSync(home), false)
})
