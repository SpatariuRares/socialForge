import { appendFileSync, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'
import { findProgram, thisMachine } from '../../src/director/find.ts'
import type { Progress } from '../../src/engine/models.ts'
import { unsupportedOn } from '../../src/listening.ts'
import { Problem } from '../../src/problem.ts'
import { fake, prints } from '../director/fake.ts'
import { write } from '../store/support.ts'
import { heard, swallowed } from '../take/support.ts'
import { computer, fakeEngine, missing, run, start } from './support.ts'

/** A page's project in the author's folder, with one draft. */
function project(home: string) {
  write(join(home, 'pagina', 'reelforge.toml'), '')
  write(join(home, 'pagina', 'brand', 'voice.md'), 'Frasi corte.')
  const draft = join(home, 'pagina', 'content', 'drafts', '2026-12-23-pane')
  write(join(draft, 'copy.json'), { title: 'Il pane' })
  return { root: join(home, 'pagina'), content: join(home, 'pagina', 'content'), draft }
}

const second = Array<number>(16_000).fill(0.1)
const moments = (draft: string) => JSON.parse(readFileSync(join(draft, 'bloopers.json'), 'utf8')).sessions[0].moments

describe('a take', () => {
  test('is heard, judged and saved in the draft, with its audio in the data folder', async () => {
    const { data, home } = computer()
    const { draft } = project(home)
    const { engine, phrases, log } = fakeEngine()
    phrases.push(heard('Una storia familiare.', 0.1, { slurred: swallowed }), heard('Una storia familiare.', 1.2))
    const screen = await start(['--content=pagina/content'], engine)
    expect(screen.opened).toEqual([screen.url])
    const page = await screen.page()
    expect(await page.next('ready')).toMatchObject({ drafts: [{ id: '2026-12-23-pane', title: 'Il pane' }], agent: null })
    page.say({ type: 'start', draft: '2026-12-23-pane', director: false })
    await page.next('started')
    for (let n = 0; n < 15; n++) page.hear(second.slice(0, 1600))
    await page.next('box')
    page.say({ type: 'end' })
    await page.next('finished')
    expect(moments(draft)).toMatchObject([{ kind: 'stumble', words: ['familiare'], repeated_by: 2 }, { kind: 'repetition' }])
    expect(readdirSync(join(data, 'sessions'))).toHaveLength(1)
    expect(log.closed).toBe(1)
  })

  test('ends when the author says it, without the button', async () => {
    computer()
    const { engine, phrases } = fakeEngine()
    phrases.push(heard('Il pane riposa tutta la notte.', 0.1), heard('Ok, finito.', 2.5))
    const page = await (await start([], engine)).page()
    page.say({ type: 'start', draft: null, director: false })
    await page.next('started')
    for (let n = 0; n < 40; n++) page.hear(second.slice(0, 1600))
    expect(await page.next('finished')).toEqual({ type: 'finished', moments: [], unsaved: 0 })
  })

  test('in progress is closed and kept when the author stops the prompter', async () => {
    const { home } = computer()
    const { draft } = project(home)
    const { engine, phrases, log } = fakeEngine()
    phrases.push(heard('Una storia familiare.', 0.1, { slurred: swallowed }))
    const screen = await start(['--content=pagina/content', '--no-open'], engine)
    expect(screen.opened).toEqual([])
    const page = await screen.page()
    page.say({ type: 'start', draft: '2026-12-23-pane', director: false })
    await page.next('started')
    expect(await screen.stop()).toBe(0)
    expect(moments(draft)).toMatchObject([{ kind: 'stumble' }])
    expect(log.closed).toBe(1)
  })

  test('without a content folder is only a trial, and the terminal says how to give one', async () => {
    computer()
    const screen = await start([])
    expect(screen.out).toMatch(/only a trial.*--content=<folder>/)
    const page = await screen.page()
    expect(await page.next('ready')).toMatchObject({ drafts: [] })
    page.say({ type: 'start', draft: null, director: false })
    expect(await page.next('started')).toEqual({ type: 'started', saving: null })
  })

  test('of a content folder without drafts: page and terminal say where they looked', async () => {
    const { home } = computer()
    const { root, content } = project(home)
    write(join(root, 'reelforge.toml'), '[states]\ndrafts = "bozze"\n')
    const screen = await start(['--content=pagina/content'])
    const folder = join(content, 'bozze')
    expect(screen.out).toContain(`no draft in ${folder}`)
    expect(await (await screen.page()).next('ready')).toMatchObject({ folder, drafts: [] })
  })

  test('forgives the words the author adds to the list, from the next take on', async () => {
    const { data } = computer()
    const { engine, phrases } = fakeEngine()
    phrases.push(heard('Una storia familiare.', 0.1, { slurred: swallowed }))
    const screen = await start([], engine)
    const list = join(data, 'known-words.txt')
    expect(screen.out).toContain(list)
    expect(readFileSync(list, 'utf8')).toMatch(/^(#.*\n)+$/)
    const page = await screen.page()
    const take = async () => {
      page.say({ type: 'start', draft: null, director: false })
      await page.next('started')
      page.say({ type: 'end' })
      return (await page.next('finished')).moments.length
    }
    expect(await take()).toBe(1)
    appendFileSync(list, '\r\n# nomi\r\nFamiliare\r\n')
    expect(await take()).toBe(0)
  })
})

describe('what is remembered', () => {
  test('the content folder and the agent of the last start', async () => {
    const { home } = computer()
    const { content, root } = project(home)
    const agent = fake(prints({ notes: [] }), 'codex')
    vi.stubEnv('PATH', agent.bin)
    await (await start(['--content=pagina/content', '--agent=codex'])).stop()
    const next = await start([])
    expect(next.out).toContain(content)
    expect(next.out).toMatch(new RegExp(`project +${root.replaceAll('\\', '\\\\')}\n`))
    if (process.platform !== 'win32') expect(await (await next.page()).next('ready')).toMatchObject({ agent: 'Codex' })
    await next.stop()
    await (await start(['--agent=off'])).stop()
    const off = await start([])
    expect(await (await off.page()).next('ready')).toMatchObject({ agent: null, drafts: [{ id: '2026-12-23-pane' }] })
  })

  test('a content folder that is gone leaves the trial', async () => {
    const { home } = computer()
    const { content, root } = project(home)
    await (await start(['--content=pagina/content'])).stop()
    rmSync(root, { recursive: true })
    expect((await start([])).out).toContain(`the last one, ${content}, is not there now: only a trial`)
  })

  test('what the author wrote in the settings is kept: the bands of the pace, and a command as the director', async () => {
    const { data, home } = computer()
    project(home)
    const agent = fake(prints({ notes: [] }), 'regista.js')
    const command = [...agent.command, 'due parole']
    const file = write(join(data, 'settings.json'), { agent: command, calmUpTo: 1, briskUpTo: 2, mine: true })
    const { engine, log } = fakeEngine()
    const screen = await start(['--content=pagina/content'], engine)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ agent: command, calmUpTo: 1, briskUpTo: 2, mine: true, content: join(home, 'pagina', 'content') })
    const page = await screen.page()
    expect(await page.next('ready')).toMatchObject({ agent: 'node' })
    page.say({ type: 'start', draft: null, director: true })
    await page.next('started')
    log.events!.pace(6, 4, 4)
    expect(await page.next('pace')).toMatchObject({ wordsPerSecond: 1.5, band: 'brisk' })
    log.events!.phrase(heard('Il pane riposa tutta la notte.', 0.1))
    page.say({ type: 'end' })
    await page.next('director')
    expect(agent.calls()[0]!.args).toEqual(['due parole'])
  })

  test.each([
    ['{"content": 3', /cannot be read \(.*\): correct it or delete it$/],
    ['{"calmUpTo": 5}', /: "calmUpTo" and "briskUpTo" are words per second, .* not 5 and 4\.5$/],
    ['{"briskUpTo": "4"}', /: "calmUpTo" and "briskUpTo" are .* not 3\.5 and "4"$/],
    ['{"agent": ["", "x"]}', /: "agent" is claude, codex, agy, null, or a command as a list .*, not \["","x"\]$/],
  ])('a mistake in the settings (%s) is told in one line, and the file is left alone', async (text, message) => {
    const { data } = computer()
    const file = write(join(data, 'settings.json'), text)
    const { code, out, err } = await run([])
    expect([code, out]).toEqual([1, ''])
    expect(err.trimEnd()).toMatch(message)
    expect(err.trimEnd()).not.toContain('\n')
    expect(readFileSync(file, 'utf8')).toBe(text)
  })
})

const agy = await findProgram('agy', thisMachine())

describe('the director', () => {
  test.skipIf(process.platform === 'win32')('reads the draft of the take and the rules of its project', async () => {
    const { home } = computer()
    const { draft } = project(home)
    const agent = fake(prints({ notes: [{ kind: 'keep', phrases: [1], text: 'Chiara.' }] }), 'claude')
    vi.stubEnv('PATH', agent.bin)
    const { engine, phrases } = fakeEngine()
    phrases.push(heard('Il pane riposa tutta la notte.', 0.1))
    const page = await (await start(['--content=pagina/content', '--agent=claude'], engine)).page()
    page.say({ type: 'start', draft: '2026-12-23-pane', director: true })
    await page.next('started')
    page.say({ type: 'end' })
    expect((await page.next('director')).notes).toMatchObject([{ kind: 'keep', text: 'Chiara.' }])
    expect(agent.calls()[0]!.request).toContain('Il pane riposa tutta la notte.')
    expect(agent.calls()[0]!.request).toContain('Frasi corte.')
    expect(agent.calls()[0]!.request).toContain('"title":"Il pane"')
    expect(JSON.parse(readFileSync(join(draft, 'bloopers.json'), 'utf8')).sessions[0].director).toMatchObject({ agent: 'claude' })
  })

  test.skipIf(agy)('that is not installed is off, and the prompter starts all the same', async () => {
    computer()
    const screen = await start(['--agent=agy'])
    expect(screen.err).toMatch(/^agy is not on this computer: the director stays off\..*\n$/)
    expect(await (await screen.page()).next('ready')).toMatchObject({ agent: null })
  })
})

describe('the models', () => {
  test('are downloaded at the start, with their progress in the terminal', async () => {
    computer()
    const screen = await start([], fakeEngine({ models: missing(1_030_000_000) }).engine)
    await vi.waitFor(() => expect(screen.out).toMatch(/only this once: 1\.03 GB\n  50%\n  100%\nThe models are ready\.\n$/))
  })

  test('a take that comes before they are ready waits, with the progress on the page', async () => {
    computer()
    const { promise: arrived, resolve: arrive } = Promise.withResolvers<never>()
    let tell: Progress = () => {}
    const { engine } = fakeEngine({
      models(progress) {
        tell = progress
        return arrived
      },
    })
    const page = await (await start([], engine)).page()
    page.say({ type: 'start', draft: null, director: false })
    const progress = setInterval(() => tell('encoder', 50, 100), 5)
    expect(await page.next('loading')).toEqual({ type: 'loading', what: 'scarico i modelli', done: 50, total: 100 })
    clearInterval(progress)
    arrive({} as never)
    await page.next('started')
  })

  test('that did not arrive are asked for again by the next take', async () => {
    computer()
    let asked = 0
    const { engine } = fakeEngine({
      async models() {
        if (++asked === 1) throw new Error('The download of encoder.int8.onnx stopped (no network).')
        return {} as never
      },
    })
    const screen = await start([], engine)
    await vi.waitFor(() => expect(screen.err).toMatch(/stopped \(no network\)\.\n/))
    const page = await screen.page()
    page.say({ type: 'start', draft: null, director: false })
    await page.next('started')
  })

  test('that do not load are told in Italian on the page, and with their reason in the terminal', async () => {
    computer()
    const listen = () => Promise.reject(new Problem('The literal model did not start: no memory.', 'Uno dei modelli non parte.'))
    const screen = await start([], fakeEngine({ listen }).engine)
    const page = await screen.page()
    page.say({ type: 'start', draft: null, director: false })
    expect((await page.next('error')).message).toBe('Non riesco a cominciare. Uno dei modelli non parte.')
    expect(screen.err).toContain('The literal model did not start: no memory.\n')
  })

  test('still on their way do not hold back the author who stops the prompter', async () => {
    computer()
    const screen = await start([], fakeEngine({ models: () => new Promise(() => {}) }).engine)
    const page = await screen.page()
    page.say({ type: 'start', draft: null, director: false })
    await page.next('ready')
    expect(await screen.stop()).toBe(0)
  })
})

describe('a start that cannot be', () => {
  test('on a port already taken says so in one line', async () => {
    computer()
    const { port } = new URL((await start([])).url)
    const second = await run([`--port=${port}`])
    expect([second.code, second.out]).toEqual([1, ''])
    expect(second.err).toMatch(new RegExp(`^port ${port} is taken: .*--port=<n>\n$`))
  })

  test('with a content or project folder that is not there stops with one line, and remembers nothing', async () => {
    const { data, home } = computer()
    expect(await run(['--content=niente'])).toEqual({ code: 1, out: '', err: `no content folder at ${join(home, 'niente')}\n` })
    expect(await run(['--project=niente'])).toEqual({ code: 1, out: '', err: `no project folder at ${join(home, 'niente')}\n` })
    expect(existsSync(join(data, 'settings.json'))).toBe(false)
  })

  test('on a Mac with an Intel processor says why', async () => {
    computer()
    const engine = fakeEngine({ unsupported: unsupportedOn('darwin', 'x64') }).engine
    expect(await run([], engine)).toMatchObject({ code: 1, out: '', err: expect.stringMatching(/^the prompter does not run on Macs with an Intel processor.*\n$/) })
    expect(unsupportedOn('darwin', 'arm64')).toBe(null)
  })
})
