import { request } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DirectorError } from '../../src/director/director.ts'
import { Problem } from '../../src/problem.ts'
import { startServer } from '../../src/server/server.ts'
import type { ScreenParts } from '../../src/server/parts.ts'
import { directed, draft, fakeParts, heard, openPage, stumble } from './fakes.ts'

const stops: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const stop of stops.splice(0)) await stop()
})

async function serve(overrides: Partial<ScreenParts> = {}) {
  const fakes = fakeParts(overrides)
  const server = await startServer(fakes.parts, { port: 0 })
  stops.push(server.close)
  return { ...fakes, ...server }
}

/** A page that is recording. */
async function recording(overrides: Partial<ScreenParts> = {}, start: { draft?: string | null; director?: boolean } = {}) {
  const served = await serve(overrides)
  const page = await openPage(served.url)
  page.say({ type: 'start', draft: draft.id, director: false, ...start })
  await page.next('started')
  return { ...served, page }
}

function get(url: string, headers: Record<string, string> = {}): Promise<{ status?: number; body: string; headers: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    request(url, { headers }, async (response) => {
      let body = ''
      for await (const chunk of response) body += chunk
      resolve({ status: response.statusCode, body, headers: response.headers })
    }).on('error', reject).end()
  })
}

describe('the page', () => {
  it('is served on this machine, with nothing allowed from elsewhere', async () => {
    const { url } = await serve()
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const page = await get(url)
    expect(page.status).toBe(200)
    expect(page.body).toContain('<html lang="it">')
    expect(page.headers['content-security-policy']).toContain("default-src 'self'")
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'")
  })

  it('serves its own files and no other', async () => {
    const { url } = await serve()
    expect((await get(`${url}/style.css`)).headers['content-type']).toContain('text/css')
    expect((await get(`${url}/..%2fpackage.json`)).status).toBe(404)
    expect((await get(`${url}/nothing.js`)).status).toBe(404)
    expect((await get(`${url}//`)).status).toBe(404)
  })

  it('is refused under another host name or to another origin', async () => {
    const { url } = await serve()
    const port = new URL(url).port
    expect((await get(url, { host: `evil.example:${port}` })).status).toBe(403)
    expect((await get(url, { origin: 'http://evil.example' })).status).toBe(403)
    expect((await get(url, { host: `localhost:${port}` })).status).toBe(200)
  })
})

describe('the socket', () => {
  it.each([
    ['another origin', { origin: 'http://evil.example' }],
    ['another port of this machine', { origin: 'http://127.0.0.1:1' }],
    ['a page without an origin', { origin: 'null' }],
    ['another host name', { host: 'evil.example' }],
  ])('refuses %s', async (_, headers) => {
    const { url } = await serve()
    await expect(openPage(url, headers)).rejects.toThrow('403')
  })

  it('tells the page the drafts and the agent', async () => {
    const { url } = await serve()
    const page = await openPage(url)
    expect(await page.next('ready')).toEqual({ type: 'ready', folder: '/posts', drafts: [{ id: draft.id, title: draft.title }], agent: 'Claude Code' })
  })
})

describe('while recording', () => {
  it('shows the loading of the models, then where the take is saved', async () => {
    const { url, log } = await serve()
    const page = await openPage(url)
    page.say({ type: 'start', draft: draft.id, director: false })
    expect(await page.next('loading')).toEqual({ type: 'loading', what: 'modello', done: 1, total: 2 })
    expect(await page.next('started')).toEqual({ type: 'started', saving: 'La ricetta del pane' })
    expect(log.opened).toEqual([draft])
  })

  it('shows what the take answers and saves a moment at once', async () => {
    const { page, listener, log } = await recording()
    listener.events.speaking(true, 1)
    expect((await page.next('box')).box).toEqual({ state: 'speaking' })
    listener.events.pace(9, 3, 2)
    expect(await page.next('pace')).toEqual({ type: 'pace', wordsPerSecond: 3, band: 'calm' })
    listener.events.phrase(heard('metto il lievito nella farina'))
    expect((await page.next('box')).box).toEqual({ state: 'not-ok', words: ['lievito'], from: 'metto il' })
    expect((await page.next('moment')).moment).toEqual(stumble)
    expect(log.saved).toEqual([stumble])
  })

  it('keeps the audio and tells the take the time of the session', async () => {
    const { page, log } = await recording()
    page.hear([0, 0.5, -1, 0.25])
    page.hear(new Array(15_996).fill(0))
    await vi.waitFor(() => expect(log.samples).toHaveLength(16_000))
    expect(log.samples.slice(0, 4)).toEqual([0, 0.5, -1, 0.25])
    expect(log.ticks.at(-1)).toBe(1)
  })

  it('saves nothing in a trial', async () => {
    const { page, listener, log } = await recording({}, { draft: null })
    expect(page.received.at(-1)).toEqual({ type: 'started', saving: null })
    listener.events.phrase(heard('metto il lievito'))
    page.say({ type: 'end' })
    expect((await page.next('finished')).moments).toEqual([stumble])
    expect(log.opened).toEqual([])
  })
})

describe('the end of a take', () => {
  it('waits for the phrase still being heard, then closes the session', async () => {
    const { page, listener, log } = await recording()
    listener.pending = heard('metto il lievito nella farina')
    page.say({ type: 'end' })
    expect(await page.next('finished')).toEqual({ type: 'finished', moments: [stumble], unsaved: 0 })
    expect(log).toMatchObject({ saved: [stumble], closed: { listener: 1, store: 1 } })
  })

  it('comes from the voice of the author too, and only once', async () => {
    const { page, listener, log } = await recording()
    listener.events.phrase(heard('ok, finito'))
    page.say({ type: 'end' })
    await page.next('finished')
    expect(log.closed).toEqual({ listener: 1, store: 1 })
    expect(page.received.filter(({ type }) => type === 'finished')).toHaveLength(1)
  })

  it('lets the same page record again', async () => {
    const { page, log } = await recording()
    page.say({ type: 'end' })
    await page.next('finished')
    page.say({ type: 'start', draft: draft.id, director: false })
    await page.next('started')
    expect(log.opened).toHaveLength(2)
  })
})

describe('the director', () => {
  it('reads the take when the page turned it on', async () => {
    const { page, listener, log } = await recording({}, { director: true })
    listener.events.phrase(heard('metto il lievito'))
    page.say({ type: 'end' })
    expect(await page.next('directing')).toEqual({ type: 'directing', agent: 'Claude Code' })
    expect(await page.next('director')).toEqual({ type: 'director', notes: directed.notes })
    expect(page.received.map(({ type }) => type).slice(-3)).toEqual(['finished', 'directing', 'director'])
    expect(log.asked).toEqual([{ draft, phrases: [heard('metto il lievito')], moments: [stumble] }])
    expect(log.directors).toEqual([directed])
  })

  it('is not asked when the page left it off', async () => {
    const { page, log } = await recording()
    page.say({ type: 'end' })
    await page.next('finished')
    expect(log.asked).toEqual([])
  })

  it('says when it failed, after the session is safe', async () => {
    const { page, log } = await recording(
      { director: { agent: 'Codex', direct: () => Promise.reject(new DirectorError('Codex non ha risposto in 90 secondi.')) } },
      { director: true },
    )
    page.say({ type: 'end' })
    expect((await page.next('error')).message).toBe('Il regista non ha dato note. Codex non ha risposto in 90 secondi. I momenti della ripresa restano.')
    expect(page.received.some(({ type }) => type === 'finished')).toBe(true)
    expect(log.closed.store).toBe(1)
  })

  it('does not hold back the next take, nor speak over it', async () => {
    const answer = Promise.withResolvers<typeof directed>()
    const { page, log } = await recording({ director: { agent: 'claude', direct: () => answer.promise } }, { director: true })
    page.say({ type: 'end' })
    await page.next('directing')
    page.say({ type: 'start', draft: draft.id, director: false })
    await page.next('started')
    answer.resolve(directed)
    await vi.waitFor(() => expect(log.directors).toEqual([directed]))
    expect(page.received.some(({ type }) => type === 'director')).toBe(false)
  })
})

describe('when something goes wrong', () => {
  it('tells a second page that another one is recording', async () => {
    const { url, page, listener } = await recording()
    const second = await openPage(url)
    second.say({ type: 'start', draft: null, director: false })
    expect((await second.next('error')).message).toMatch(/altra pagina/)
    listener.events.speaking(true, 1)
    expect((await page.next('box')).box).toEqual({ state: 'speaking' })
  })

  it('closes the session when the page goes away, and the next page can record', async () => {
    const { url, page, listener, log } = await recording({}, { director: true })
    listener.pending = heard('metto il lievito')
    page.socket.terminate()
    await vi.waitFor(() => expect(log.closed).toEqual({ listener: 1, store: 1 }))
    expect(log.saved).toEqual([stumble])
    expect(log.asked).toEqual([])
    const next = await openPage(url)
    next.say({ type: 'start', draft: null, director: false })
    await next.next('started')
  })

  it('closes a take whose page went away while the models were loading', async () => {
    const loaded = Promise.withResolvers<void>()
    const { url, log } = await serve({
      async createListener() {
        await loaded.promise
        return { feed: () => {}, flush: async () => {}, close: async () => void log.closed.listener++ }
      },
    })
    const page = await openPage(url)
    page.say({ type: 'start', draft: draft.id, director: false })
    await page.next('ready')
    page.socket.terminate()
    const next = await openPage(url)
    next.say({ type: 'start', draft: null, director: false })
    loaded.resolve()
    await next.next('started')
    expect(log.closed).toEqual({ listener: 1, store: 1 })
  })

  it('shows a failure to save once and goes on listening', async () => {
    const full = () => { throw new Error('ENOSPC: no space left on device') }
    const { page, listener } = await recording({
      openSession: () => ({ save: full, saveDirector: full, audio: full, close: () => {} }),
    })
    page.hear([0])
    page.hear([0])
    expect((await page.next('error')).message).toContain('ENOSPC')
    listener.events.phrase(heard('metto la farina'))
    expect((await page.next('box')).box).toEqual({ state: 'ok' })
    page.say({ type: 'end' })
    await page.next('finished')
    expect(page.received.filter(({ type }) => type === 'error')).toHaveLength(1)
  })

  it('saves again at the end the moment that could not be saved, and counts those that still cannot', async () => {
    let broken = true
    const saved: number[] = []
    const store = {
      save({ id }: { id: number }) {
        if (broken || id === 2) throw new Error('the file is half written')
        saved.push(id)
      },
      saveDirector() {}, audio() {}, close: () => void saved.push(NaN),
    }
    const { parts } = fakeParts()
    const createTake = () => {
      const take = parts.createTake()
      const moments = [stumble, { ...stumble, id: 2 }]
      return { ...take, phrase: () => moments.map((moment) => ({ type: 'moment' as const, moment })), moments: () => moments }
    }
    const { page, listener } = await recording({ openSession: () => store, createTake })
    listener.events.phrase(heard('metto il lievito'))
    await page.next('error')
    broken = false
    page.say({ type: 'end' })
    expect((await page.next('finished')).unsaved).toBe(1)
    // Before the session is closed.
    expect(saved).toEqual([1, NaN])
  })

  it('does not start on a draft that is gone', async () => {
    const { url } = await serve()
    const page = await openPage(url)
    page.say({ type: 'start', draft: 'gone', director: false })
    expect((await page.next('error')).message).toMatch(/bozza/)
    page.say({ type: 'start', draft: draft.id, director: false })
    await page.next('started')
  })

  it('does not record what it cannot save', async () => {
    const { url, log } = await serve({ openSession: () => { throw new Error('EACCES') } })
    const page = await openPage(url)
    page.say({ type: 'start', draft: draft.id, director: false })
    expect((await page.next('error')).message).toContain('EACCES')
    expect(log.closed.listener).toBe(1)
    expect(page.received.some(({ type }) => type === 'started')).toBe(false)
  })

  it('shows an error of the listener', async () => {
    const { page, listener } = await recording()
    listener.events.error(new Problem('The literal model stopped.', 'L’ascolto si è interrotto.'))
    expect((await page.next('error')).message).toBe('L’ascolto si è interrotto.')
  })

  it('ignores a message it does not know', async () => {
    const { page, listener } = await recording()
    page.socket.send('{')
    page.socket.send('null')
    page.socket.send('{"type":"start"}')
    listener.events.speaking(true, 1)
    await page.next('box')
    expect(page.received.filter(({ type }) => type === 'error')).toEqual([])
  })

  it('closes the session in progress when the server stops', async () => {
    const { page, log, close } = await recording()
    await close()
    expect((await page.next('error')).message).toMatch(/chiuso/)
    await page.next('finished')
    expect(log.closed).toEqual({ listener: 1, store: 1 })
  })
})
