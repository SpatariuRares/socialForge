import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { startStudio } from '../server/studio'
import { createVoices, voiceKey, type VoiceEngine } from '../server/voice/service'
import type { VoiceClip } from '../shared/voice'

let root: string
let server: Server
let base: string
const clip = (name: string): VoiceClip => ({ audio: Buffer.from(name).toString('base64'), start: 1, end: 5, transcript: name })
const engine: VoiceEngine = {
  async prepare(clips) {
    if (clips[0].transcript === 'fail') throw new Error('private worker diagnostics')
    return Buffer.from(clips[0].audio, 'base64')
  },
  async speak(voice, text, seed) {
    return Buffer.from([Buffer.from(voice.audio, 'base64').toString(), voice.transcript, text, seed].join('|'))
  },
}

beforeEach(async () => { root = await realpath(await mkdtemp(join(tmpdir(), 'studio-voice-'))) })
afterEach(async () => {
  if (server?.listening) await new Promise<void>(resolve => server.close(() => resolve()))
  await rm(root, { force: true, recursive: true })
})

async function listen(env: NodeJS.ProcessEnv = {}) {
  const started = await startStudio({
    staticDir: join(root, 'dist'), env: { ...env, STUDIO_APP_DATA: join(root, 'local') }, cwd: root, home: root,
    voiceEngine: engine, openStore: async () => { throw new Error('unexpected credential request') },
  })
  server = started.server
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
}

const read = async (path: string) => (await fetch(base + path)).json()
function write(path: string, data: object, method = 'POST', headers: Record<string, string> = {}) {
  return fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(data) })
}
const send = async (path: string, data: object) => (await write(path, data)).json()

describe('Voice in Studio', () => {
  it('offers metadata only to MCP and honours the requested seed for this channel', async () => {
    await listen({ STUDIO_TIMEZONE: 'Europe/Rome' })
    const path = '/api/p/default/voice'
    const status = path + '?view=status'
    const { channel, voice } = await read(status)
    expect(voice).toBeNull()
    const result = await send(status, { channel, revision: null, clips: [clip('Private')] })
    expect(result.voice).toEqual({ revision: expect.any(String), savedAt: expect.any(String), seconds: 4 })
    expect(await read(status)).toEqual({ channel, voice: result.voice })
    expect((await read(path)).voice.transcript).toBe('Private')
    const request = { channel, revision: result.voice.revision, text: 'Test' }
    const take = await write(path + '/speak', { ...request, seed: 0 })
    expect(await take.text()).toBe('Private|Private|Test|0')
    expect((await write(path + '/speak', { ...request, seed: -1 })).status).toBe(422)
  })

  it('keeps 20 channels separate across restarts, including prompts, generated takes and deletion', async () => {
    const profiles = Array.from({ length: 20 }, (_, i) => ({ id: 'page' + i }))
    await writeFile(join(root, 'channels.json'), JSON.stringify({ profiles }))
    const env = { STUDIO_PROFILES: 'channels.json' }
    await listen(env)
    const paths = profiles.map(p => '/api/p/' + p.id + '/voice')
    const saved = []
    for (const [i, path] of paths.entries()) {
      const { channel, voice } = await read(path)
      expect(voice).toBeNull()
      const result = await send(path, { channel, revision: null, clips: [clip('speaker' + i)] })
      saved.push({ channel, revision: result.voice.revision })
    }
    const files = await readdir(join(root, 'local/voices'))
    expect(files).toHaveLength(20)
    if (process.platform !== 'win32') expect((await stat(join(root, 'local/voices', files[0]))).mode & 0o777).toBe(0o600)
    await new Promise<void>(resolve => server.close(() => resolve()))
    await listen(env)
    for (const [i, path] of paths.entries()) {
      const take = await write(path + '/speak', { ...saved[i], text: ' Ciao ' })
      expect(take.headers.get('content-type')).toBe('audio/wav')
      expect(take.headers.get('cache-control')).toBe('no-store')
      expect(await take.text()).toBe('speaker' + i + '|speaker' + i + '|Ciao|42')
    }
    expect(await read('/api/profiles')).toEqual({ profiles: profiles.map(({ id }) => ({ id, label: id })) })
    expect((await fetch(base + '/api/voice')).status).toBe(404)
    expect((await write(paths[0], saved[1], 'DELETE')).status).toBe(409)
    expect((await write(paths[0], saved[0], 'DELETE')).status).toBe(200)
    expect((await read(paths[0])).voice).toBeNull()
    expect((await read(paths[1])).voice.transcript).toBe('speaker1')
  })

  it('rejects stale changes and cross-origin requests, preserving the previous voice after a failed replacement', async () => {
    await listen({ STUDIO_TIMEZONE: 'Europe/Rome' })
    const path = '/api/p/default/voice'
    const { channel, voice } = await read(path)
    expect(voice).toBeNull()
    const first = { channel, revision: null, clips: [clip('One'), clip('Two')] }
    expect((await write(path + '/speak', { channel, revision: null, text: 'Ciao' })).status).toBe(409)
    expect((await write(path, first, 'POST', { origin: 'https://other.invalid' })).status).toBe(403)
    expect((await write(path, first, 'POST', { 'content-type': 'text/plain' })).status).toBe(415)
    for (const invalid of [{ start: -1 }, { end: 2 }, { end: 40 }, { audio: '/bad=path' }, { transcript: ' ' }]) {
      expect((await write(path, { ...first, clips: [{ ...clip('one'), ...invalid }] })).status).toBe(422)
    }
    const saved = (await send(path, first)).voice
    expect(saved.transcript).toBe('One Two')
    expect((await write(path, first)).status).toBe(409)
    const current = { ...first, revision: saved.revision }
    const failed = await write(path, { ...current, clips: [clip('fail')] })
    expect(failed.status).toBe(500)
    expect(await failed.text()).not.toContain('private')
    expect((await read(path)).voice).toEqual(saved)
    expect((await write(path + '/speak', { ...current, text: 'x'.repeat(301) })).status).toBe(422)
    await send(path, { ...current, clips: [clip('Three')] })
    expect((await write(path, current, 'DELETE')).status).toBe(409)
    expect((await write(path + '/speak', { ...current, text: 'old' })).status).toBe(409)
    expect((await read(path)).voice.transcript).toBe('Three')
  })

  it('rejects an old upload if a profile is moved to another project, even when both voices are empty', async () => {
    await listen()
    const setup = '/api/setup/profiles'
    const form = async (folder: string) => {
      const project = join(root, folder)
      await mkdir(join(project, 'content/drafts'), { recursive: true })
      const { folders } = await send('/api/setup/detect', { path: project })
      return { handle: 'demo', timeZone: 'Europe/Rome', folders, project }
    }
    expect((await write(setup, await form('first'))).status).toBe(200)
    const path = '/api/p/demo/voice'
    const { channel } = await read(path)
    expect((await write(setup + '/demo', await form('second'))).status).toBe(200)
    expect((await read(path)).channel).not.toBe(channel)
    expect((await write(path, { channel, revision: null, clips: [clip('old')] })).status).toBe(409)
    expect((await read(path)).voice).toBeNull()
  })

  it('runs one operation per engine while reads and other areas stay available', async () => {
    let finish!: (audio: Buffer) => void
    const wait = new Promise<Buffer>(resolve => { finish = resolve })
    const prepare = vi.fn(() => wait)
    const voices = createVoices(root, { ...engine, prepare })
    const a = voices(voiceKey('default', 'alice', '/a'))
    const b = voices(voiceKey('default', 'bob', '/a'))
    const saving = a.save(null, [clip('One')], false)
    await vi.waitFor(() => expect(prepare).toHaveBeenCalledOnce())
    await expect(b.save(null, [clip('Two')], false)).rejects.toMatchObject({ status: 409 })
    expect(await b.read()).toBeNull()
    finish(Buffer.from('One'))
    await saving
    expect(await b.read()).toBeNull()
    expect(prepare).toHaveBeenCalledTimes(1)
  })
})
