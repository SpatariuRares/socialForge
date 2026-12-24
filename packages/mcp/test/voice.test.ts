import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { studioVoice } from '../src/voice.ts'
import { studioFetch, type StudioFetch } from '../src/tools.ts'

const base = 'http://127.0.0.1:4321'
const meta = { revision: 'v1', seconds: 4, savedAt: '2026-12-24T11:00:00Z' }
const voice = { ...meta, audio: 'private-audio', transcript: 'private-transcript' }
let root: string
beforeEach(async () => { root = await mkdtemp(join(tmpdir(), 'mcp-voice-')) })
afterEach(async () => { await rm(root, { force: true, recursive: true }) })

it('limits status to metadata, including when an older Studio returns the entire reference', async () => {
  const request = vi.fn<StudioFetch>(async () => ({ status: 200, body: { channel: 'private-key', voice } }))
  const client = studioVoice(base, request)
  expect(await client.status('first')).toEqual({ status: 200, body: { studioProfile: 'first', voice: meta } })
  expect(request).toHaveBeenCalledWith('/api/p/first/voice?view=status')
  const stale = await client.run('first', { text: 'Test', revision: 'v0' })
  expect(stale.exitCode).toBe(1)
  expect(request).toHaveBeenCalledTimes(2)
})

it('creates a channel reference via Studio only if empty and never echoes the recordings or transcript', async () => {
  const file = join(root, 'clip.wav')
  await writeFile(file, 'fixture')
  const request = vi.fn<StudioFetch>()
    .mockResolvedValueOnce({ status: 200, body: { channel: 'two', voice: null } })
    .mockResolvedValue({ status: 200, body: { channel: 'two', voice } })
  const client = studioVoice(base, request)
  const input = { clips: [{ file, start: 0, end: 4, transcript: voice.transcript }], clean: true }
  const created = await client.run('second', input)
  expect(created.exitCode).toBe(0)
  expect(JSON.parse(created.stdout)).toEqual({ studioProfile: 'second', voice: meta })
  expect(request).toHaveBeenLastCalledWith('/api/p/second/voice?view=status', {
    method: 'POST', body: { channel: 'two', revision: null, clean: true,
      clips: [{ start: 0, end: 4, transcript: voice.transcript, audio: Buffer.from('fixture').toString('base64') }] },
  })
  expect((await client.run('second', input)).exitCode).toBe(1)
  expect(request).toHaveBeenCalledTimes(3)
})

it('pins the channel and revision, saves exact binary WAV bytes and never overwrites a take', async () => {
  const wav = Buffer.alloc(128, 0xff)
  wav.write('RIFF')
  wav.write('WAVE', 8)
  const http = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ channel: 'one', voice }))
    .mockResolvedValueOnce(new Response(wav, { headers: { 'content-type': 'audio/wav' } }))
    .mockResolvedValueOnce(Response.json({ channel: 'one', voice }))
  const client = studioVoice(base, studioFetch(base, http))
  const out = join(root, 'takes', 'first.wav')
  const input = { out, seed: 0, text: 'Ciao.', revision: 'v1' }
  const take = await client.run('first', input)
  expect(take).toMatchObject({ exitCode: 0, stdout: out })
  const [url, options] = http.mock.calls[1]!
  expect(String(url)).toBe(base + '/api/p/first/voice/speak')
  expect(options?.redirect).toBe('error')
  expect(JSON.parse(String(options?.body))).toEqual({ channel: 'one', revision: 'v1', seed: 0, text: 'Ciao.' })
  expect((await client.run('first', input)).exitCode).toBe(1)
  expect(http).toHaveBeenCalledTimes(3)
  expect(await readFile(out)).toEqual(wav)
  if (process.platform !== 'win32') expect((await stat(out)).mode & 0o777).toBe(0o600)
})

it('stops on an empty or changed channel, invalid WAV or a remote Studio URL', async () => {
  const request = vi.fn<StudioFetch>()
    .mockResolvedValueOnce({ status: 200, body: { channel: 'one', voice: null } })
    .mockResolvedValueOnce({ status: 200, body: { channel: 'one', voice } })
    .mockResolvedValueOnce({ status: 409, body: { error: 'private' } })
    .mockResolvedValueOnce({ status: 200, body: { channel: 'one', voice } })
    .mockResolvedValueOnce({ status: 200, body: 'invalid' })
  const client = studioVoice(base, request)
  const input = { text: 'Test', out: join(root, 'test.wav') }
  for (const reason of ['No voice', 'changed', 'WAV']) {
    const result = await client.run('first', input)
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain(reason)
  }
  expect((await studioVoice('https://remote.invalid', request).run('first', input)).exitCode).toBe(1)
  expect(request).toHaveBeenCalledTimes(5)
  await expect(stat(input.out)).rejects.toMatchObject({ code: 'ENOENT' })
})
