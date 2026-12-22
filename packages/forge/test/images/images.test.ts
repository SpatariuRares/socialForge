// ReelForge's tests/test_images.py: images generated with the project's Image Provider, with a
// fake `codex` and a fake `agy` (Node scripts in a temporary bin/, given to the lookup: the real
// ones are never found) or an OpenAI-compatible server behind a fake fetch: no network and no
// quota in the tests.
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { config as projectConfig, type Brand } from '../../src/project/index.ts'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import '../../src/reel/adapters.ts'
import { TIMEOUTS, type Context, type Timeouts } from '../../src/images/context.ts'
import { MediaGenError } from '../../src/images/errors.ts'
import type { Fetch } from '../../src/images/http.ts'
import { generate } from '../../src/images/images.ts'
import { fixedTools } from '../../src/images/tools.ts'
import { fakeContext } from './helpers.ts'

// The fake codex: answers `login status` with FAKE_LOGIN, and for `exec` records the arguments,
// whether stdin is closed and the API keys it gets in FAKE_LOG, then writes the image into the
// folder of -C, except with FAKE_REFUSE (its quota used up) and FAKE_SYMLINK (a link to that file).
const FAKE_CODEX = `#!${process.execPath}
const fs = require('fs'), path = require('path')
const args = process.argv.slice(2)
if (args[0] === 'login' && args[1] === 'status') { console.log(process.env.FAKE_LOGIN); process.exit(0) }
const log = process.env.FAKE_LOG
const seen = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : []
const stdin = fs.fstatSync(0), nul = fs.statSync('/dev/null')
const keys = ['OPENAI_API_KEY', 'CODEX_API_KEY'].filter((key) => key in process.env)
seen.push({ args, stdin_closed: stdin.rdev === nul.rdev && stdin.ino === nul.ino, api_keys: keys })
fs.writeFileSync(log, JSON.stringify(seen))
if (process.env.FAKE_REFUSE) { console.log("You've hit your usage limit. Try again later."); process.exit(1) }
const folder = args[args.indexOf('-C') + 1]
if (process.env.FAKE_SYMLINK) { fs.symlinkSync(process.env.FAKE_SYMLINK, path.join(folder, 'image.png')); process.exit(0) }
fs.writeFileSync(path.join(folder, 'image.png'), Buffer.from('\\x89PNG fake', 'latin1'))
`

// The fake agy: records its arguments, its folder, whether stdin is closed, the Google keys it
// gets and the files of its folder in FAKE_AGY_LOG, then answers like `agy -p --output-format
// json`, with the variations of the Python fake (FAKE_AGY_LOGGED_OUT, _ERROR, _NOTHING, _SYMLINK,
// _SLEEP, _SAY).
const FAKE_AGY = `#!${process.execPath}
const fs = require('fs'), path = require('path')
const args = process.argv.slice(2)
const log = process.env.FAKE_AGY_LOG
const seen = fs.existsSync(log) ? JSON.parse(fs.readFileSync(log, 'utf8')) : []
const stdin = fs.fstatSync(0), nul = fs.statSync('/dev/null')
const keys = ['GEMINI_API_KEY', 'GOOGLE_API_KEY'].filter((key) => key in process.env)
const files = []
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); e.isDirectory() ? walk(p) : files.push(p) } }
walk(process.cwd())
seen.push({ args, cwd: process.cwd(), stdin_closed: stdin.rdev === nul.rdev && stdin.ino === nul.ino, api_keys: keys, files: files.sort() })
fs.writeFileSync(log, JSON.stringify(seen))
const finish = () => {
  if (process.env.FAKE_AGY_ERROR) { console.log(JSON.stringify({ conversation_id: '', status: 'ERROR', response: '', error: process.env.FAKE_AGY_ERROR })); process.exit(1) }
  if (process.env.FAKE_AGY_SYMLINK) fs.symlinkSync(process.env.FAKE_AGY_SYMLINK, 'image.png')
  else if (!process.env.FAKE_AGY_NOTHING) fs.writeFileSync('image.png', Buffer.from('\\x89PNG agy', 'latin1'))
  console.log(JSON.stringify({ conversation_id: 'c', status: 'SUCCESS', response: process.env.FAKE_AGY_SAY || 'Generated image.png' }))
}
if (process.env.FAKE_AGY_LOGGED_OUT) {
  process.stderr.write('Authentication required. Please visit the URL to log in:\\n  https://accounts.google.com/o/oauth2/auth?fake\\n')
  setTimeout(() => process.exit(1), 30000)
} else setTimeout(finish, Number(process.env.FAKE_AGY_SLEEP || '0') * 1000)
`

/** A project with no [providers]: its Image Provider is the default, codex. */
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
formats = ["image"]
`

const OPENAI_COMPATIBLE = `
[providers]
images = "openai-compatible"

[images.openai-compatible]
url = "http://images.test/"
model = "gpt-image-1"
key_env = "IMAGES_TEST_KEY"
`
const PNG = Buffer.from('\x89PNG drawn by the server', 'latin1')

/** The fixture of FakeCodexTest: a temporary folder with the fake codex (and agy) in bin/, a
 * reference image, `out` and a project whose reelforge.toml is PROJECT followed by `providers`. */
class Fixture {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'media-gen-images-')))
  root = join(this.tmp, 'project')
  bin = join(this.tmp, 'bin')
  log = join(this.tmp, 'calls.json')
  agyLog = join(this.tmp, 'agy-calls.json')
  reference = join(this.tmp, 'foglio.webp')
  out = join(this.tmp, 'out')
  environment: Record<string, string>
  timeouts: Timeouts = TIMEOUTS
  fetch: Fetch = async () => {
    throw new Error('no image API')
  }

  readonly providers: string
  constructor(providers = '') {
    this.providers = providers
    mkdirSync(this.root)
    mkdirSync(this.bin)
    this.writeProject()
    for (const [tool, script] of [
      ['codex', FAKE_CODEX],
      ['agy', FAKE_AGY],
    ] as const) {
      writeFileSync(join(this.bin, tool), script)
      chmodSync(join(this.bin, tool), 0o755)
    }
    writeFileSync(this.reference, 'RIFF fake')
    this.environment = { PATH: `${this.bin}:${process.env.PATH}`, FAKE_LOG: this.log, FAKE_AGY_LOG: this.agyLog, FAKE_LOGIN: 'Logged in using ChatGPT' }
  }

  writeProject(extra = ''): void {
    writeFileSync(join(this.root, 'reelforge.toml'), PROJECT + this.providers + extra)
  }

  calls(): Array<{ args: string[]; stdin_closed: boolean; api_keys: string[] }> {
    return existsSync(this.log) ? JSON.parse(readFileSync(this.log, 'utf8')) : []
  }

  agyCalls(): Array<{ args: string[]; cwd: string; stdin_closed: boolean; api_keys: string[]; files: string[] }> {
    return existsSync(this.agyLog) ? JSON.parse(readFileSync(this.agyLog, 'utf8')) : []
  }

  /** The context: the fakes of bin/ (none when `PATH` leaves bin/ out), this fetch. */
  context(env: Record<string, string>): Context {
    const withBin = (env.PATH ?? '').includes(this.bin)
    return fakeContext({
      env,
      fetch: this.fetch,
      timeouts: this.timeouts,
      tools: fixedTools(withBin ? { codex: join(this.bin, 'codex'), agy: join(this.bin, 'agy') } : {}),
    })
  }

  async generate(options: { prompt?: string; references?: string[]; name?: string; provider?: string | null; env?: Record<string, string>; drop?: string[] } = {}): Promise<string> {
    const env: Record<string, string> = { ...this.environment, ...(options.env ?? {}) }
    for (const key of options.drop ?? []) delete env[key]
    const project = projectConfig.load(this.root)
    return generate(
      options.prompt ?? 'Una forbice',
      options.references ?? [this.reference],
      options.name ?? 'forbici',
      this.out,
      { config: project, pack: {} as Brand, cwd: this.root, context: this.context(env) },
      options.provider ?? null,
    )
  }

  cleanup(): void {
    rmSync(this.tmp, { recursive: true, force: true })
  }
}

async function stop(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  } catch (error) {
    if (error instanceof MediaGenError) return error.message
    throw error
  }
  throw new Error('it did not stop')
}

describe('GenerateTest', () => {
  let t: Fixture
  beforeEach(() => void (t = new Fixture()))
  afterEach(() => t.cleanup())

  it('test_codex_draws_the_image_into_out', async () => {
    const image = await t.generate()
    expect(image).toBe(join(t.out, 'forbici.png'))
    expect(readFileSync(image).toString('latin1')).toBe('\x89PNG fake')
    const [call, ...more] = t.calls()
    expect(more).toEqual([])
    // With stdin open, in the background `codex exec` waits for more input and never starts.
    expect(call!.stdin_closed).toBe(true)
    const args = call!.args
    expect(args[0]).toBe('exec')
    expect(args[args.indexOf('-i') + 1]).toBe(t.reference)
    const prompt = args.find((arg) => arg.includes('Una forbice'))!
    expect(prompt).toContain('image.png')
  })

  it('test_codex_is_the_one_the_project_chooses', async () => {
    t.writeProject('\n[providers]\nimages = "codex"\n')
    const image = await t.generate()
    expect(readFileSync(image).toString('latin1')).toBe('\x89PNG fake')
    expect(t.calls()).toHaveLength(1)
  })

  it('test_a_login_with_an_api_key_stops_before_spending', async () => {
    expect(await stop(t.generate({ env: { FAKE_LOGIN: 'Logged in using an API key - sk-proj-***' } }))).toContain('codex login')
    expect(t.calls()).toEqual([])
  })

  it('test_an_api_key_in_the_environment_never_reaches_codex', async () => {
    await t.generate({ env: { OPENAI_API_KEY: 'sk-test', CODEX_API_KEY: 'sk-test' } })
    expect(t.calls()[0]!.api_keys).toEqual([])
  })

  it('test_a_logged_out_codex_stops_before_spending', async () => {
    await stop(t.generate({ env: { FAKE_LOGIN: 'Not logged in. Run codex login to use ChatGPT' } }))
    expect(t.calls()).toEqual([])
  })

  it('test_a_name_that_is_not_a_plain_word_stops_before_spending', async () => {
    await stop(t.generate({ references: [], name: 'eu/bandiera' }))
    expect(t.calls()).toEqual([])
  })

  it('test_without_codex_it_says_what_is_missing', async () => {
    expect(await stop(t.generate({ env: { PATH: join(t.tmp, 'vuota') } }))).toContain('Codex')
  })

  it('test_an_image_that_is_a_link_is_never_read', async () => {
    const secret = join(t.tmp, 'secret.txt')
    writeFileSync(secret, 'not an image')
    expect((await stop(t.generate({ env: { FAKE_SYMLINK: secret } }))).startsWith('Codex did not draw forbici:')).toBe(true)
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
  })

  it('test_an_image_never_drawn_stops_with_the_answer_of_codex', async () => {
    expect(await stop(t.generate({ env: { FAKE_REFUSE: '1' } }))).toContain('usage limit')
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
  })
})

interface Sent {
  url: string
  method: string
  headers: Record<string, string>
  body: Buffer
}

/** The parts of a multipart body, by name. */
function form(request: Sent): Record<string, string[]> {
  const boundary = /boundary=(\S+)/.exec(request.headers['Content-Type']!)![1]!
  const parts: Record<string, string[]> = {}
  for (const chunk of request.body.toString('latin1').split(`--${boundary}`).slice(1, -1)) {
    const [head, ...rest] = chunk.replace(/^\r\n/, '').split('\r\n\r\n')
    const name = /name="([^"]*)"/.exec(head!)![1]!
    ;(parts[name] ??= []).push(rest.join('\r\n\r\n').replace(/\r\n$/, ''))
  }
  return parts
}

type Answer = Buffer | string | Error | (() => Response)

describe('OpenAICompatibleTest', () => {
  let t: Fixture
  let requests: Sent[]
  let answer: Answer
  let files: Record<string, Answer>

  beforeEach(() => {
    t = new Fixture(OPENAI_COMPATIBLE)
    t.environment.IMAGES_TEST_KEY = 'sk-test'
    requests = []
    answer = JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] })
    files = {}
    t.fetch = async (url, init) => {
      requests.push({ url, method: init.method, headers: { ...init.headers }, body: Buffer.from(init.body ?? new Uint8Array()) })
      const found = files[url] ?? answer
      if (found instanceof Error) throw found
      if (typeof found === 'function') return found()
      return new Response(typeof found === 'string' ? Buffer.from(found) : found, { status: 200 })
    }
  })
  afterEach(() => t.cleanup())

  const draw = (references?: string[], env?: Record<string, string>, drop?: string[]) => t.generate({ prompt: 'A pair of scissors', name: 'scissors', references, env, drop })

  it('test_with_references_it_asks_for_an_edit_and_saves_the_png', async () => {
    const other = join(t.tmp, 'meme.png')
    writeFileSync(other, 'PNG template')
    const image = await draw([t.reference, other])
    expect(image).toBe(join(t.out, 'scissors.png'))
    expect(readFileSync(image).equals(PNG)).toBe(true)
    expect(requests).toHaveLength(1)
    const [request] = requests
    expect(request!.url).toBe('http://images.test/v1/images/edits')
    expect(request!.method).toBe('POST')
    expect(request!.headers.Authorization).toBe('Bearer sk-test')
    expect(form(request!)).toEqual({ model: ['gpt-image-1'], prompt: ['A pair of scissors'], n: ['1'], 'image[]': ['RIFF fake', 'PNG template'] })
    // The project chose openai-compatible: Codex is never run.
    expect(t.calls()).toEqual([])
  })

  it('test_without_references_it_asks_for_a_generation_with_the_size', async () => {
    t.writeProject('size = "1024x1536"\n')
    const image = await draw([])
    expect(readFileSync(image).equals(PNG)).toBe(true)
    const [request] = requests
    expect(request!.url).toBe('http://images.test/v1/images/generations')
    expect(request!.headers.Authorization).toBe('Bearer sk-test')
    expect(request!.headers['Content-Type']).toBe('application/json')
    expect(JSON.parse(request!.body.toString())).toEqual({ model: 'gpt-image-1', prompt: 'A pair of scissors', n: 1, size: '1024x1536' })
  })

  it('test_an_answer_with_a_link_instead_of_the_image_is_downloaded', async () => {
    const link = 'http://files.test/drawn.png'
    answer = JSON.stringify({ data: [{ url: link }] })
    files[link] = PNG
    const image = await draw([])
    expect(readFileSync(image).equals(PNG)).toBe(true)
    const [api, download] = requests
    expect(JSON.parse(api!.body.toString())).not.toHaveProperty('response_format')
    expect(download!.url).toBe(link)
    // The link is not the provider's API: the key stays with the provider.
    expect(download!.headers.Authorization).toBeUndefined()
  })

  it('test_the_key_comes_from_the_env_files_of_the_project_and_is_never_printed', async () => {
    writeFileSync(join(t.root, '.env.local'), 'IMAGES_TEST_KEY=sk-from-file\n')
    await draw(undefined, { IMAGES_TEST_KEY: '' })
    expect(requests[0]!.headers.Authorization).toBe('Bearer sk-from-file')
    // Without the key anywhere it stops naming the variable, before any request.
    unlinkSync(join(t.root, '.env.local'))
    requests = []
    expect(await stop(draw(undefined, { IMAGES_TEST_KEY: '' }))).toBe(
      `openai-compatible /v1/images/edits: IMAGES_TEST_KEY is missing from the environment and from the .env files of ${t.root}`,
    )
    expect(requests).toEqual([])
  })

  it('test_from_a_worktree_the_key_comes_from_the_env_files_of_the_main_checkout', async () => {
    const main = join(t.tmp, 'main')
    const worktree = join(t.tmp, 'worktree')
    const git = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com']
    execFileSync('git', [...git, 'init', '-q', main])
    execFileSync('git', [...git, '-C', main, 'commit', '-q', '--allow-empty', '-m', 'start'])
    execFileSync('git', [...git, '-C', main, 'worktree', 'add', '-q', worktree])
    writeFileSync(join(main, '.env.local'), 'IMAGES_TEST_KEY=sk-from-the-main-checkout\n')
    t.root = worktree
    t.writeProject()
    await draw(undefined, { IMAGES_TEST_KEY: '' })
    expect(requests[0]!.headers.Authorization).toBe('Bearer sk-from-the-main-checkout')
  })

  it('test_a_failed_request_stops_in_one_line_and_writes_nothing', async () => {
    const coded = (code: string, message: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(message), { code }) })
    const notFound = process.platform === 'linux' ? '[Errno -2] Name or service not known' : '[Errno 8] nodename nor servname provided, or not known'
    const dropped = () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(coded('ECONNRESET', 'read ECONNRESET'))
          },
        }),
      )
    const failures: Record<string, Answer> = {
      'HTTP 400 bad prompt': () => new Response('bad prompt', { status: 400 }),
      // urllib's URLError of a name not known: here the ENOTFOUND of the lookup.
      [`unreachable (${notFound})`]: coded('ENOTFOUND', 'getaddrinfo ENOTFOUND images.test'),
      'no answer in 600 s': new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      'no image in the answer': JSON.stringify({ data: [] }),
      // The connection drops before the answer, or while its body is read.
      'connection lost (Remote end closed connection without response)': coded('UND_ERR_SOCKET', 'other side closed'),
      'connection lost ([Errno 54] Connection reset by peer)': dropped,
    }
    for (const [problem, failure] of Object.entries(failures)) {
      answer = failure
      const said = await stop(draw([]))
      if (problem.includes('Errno 54') && process.platform === 'linux') expect(said).toBe('openai-compatible /v1/images/generations: connection lost ([Errno 104] Connection reset by peer)')
      else expect(said, problem).toBe(`openai-compatible /v1/images/generations: ${problem}`)
      expect(said).not.toContain('sk-test')
      expect(existsSync(t.out)).toBe(false)
    }
  })

  it('test_a_failed_download_of_the_link_stops_in_one_line_and_writes_nothing', async () => {
    const link = 'http://files.test/drawn.png'
    answer = JSON.stringify({ data: [{ url: link }] })
    files[link] = () => new Response('gone', { status: 404 })
    expect(await stop(draw([]))).toBe('openai-compatible /v1/images/generations: HTTP 404 gone')
    expect(existsSync(t.out)).toBe(false)
  })
})

describe('AgyTest', () => {
  let t: Fixture
  beforeEach(() => void (t = new Fixture('\n[providers]\nimages = "agy"\n')))
  afterEach(() => t.cleanup())

  it('test_agy_draws_the_image_into_out_with_the_reference', async () => {
    const image = await t.generate()
    expect(image).toBe(join(t.out, 'forbici.png'))
    expect(readFileSync(image).toString('latin1')).toBe('\x89PNG agy')
    const [call] = t.agyCalls()
    expect(t.calls()).toEqual([])
    // With stdin open agy may wait for an authorization code.
    expect(call!.stdin_closed).toBe(true)
    const args = call!.args
    expect(args[args.indexOf('--output-format') + 1]).toBe('json')
    // agy runs in its sandbox, with its permission checks, like codex in workspace-write.
    expect(args).toContain('--sandbox')
    expect(args).not.toContain('--dangerously-skip-permissions')
    expect(args).not.toContain('--add-dir')
    const prompt = args[args.indexOf('-p') + 1]!
    expect(prompt).toContain('Una forbice')
    expect(prompt).toContain('image.png')
    // The reference is copied into the folder agy works in, the only one it is given.
    expect(call!.files).toHaveLength(1)
    const copied = call!.files[0]!
    // The folder is gone: the copy is named by its path inside it.
    expect(copied.startsWith(call!.cwd + '/')).toBe(true)
    expect(basename(copied)).toBe(basename(t.reference))
    expect(prompt).toContain(copied.slice(call!.cwd.length + 1))
    expect(existsSync(join(t.tmp, 'image.png'))).toBe(false)
  })

  it('test_a_google_api_key_in_the_environment_never_reaches_agy', async () => {
    await t.generate({ env: { GEMINI_API_KEY: 'AIza-test', GOOGLE_API_KEY: 'AIza-test' } })
    expect(t.agyCalls()[0]!.api_keys).toEqual([])
  })

  it('test_without_agy_it_says_what_is_missing_in_one_line', async () => {
    expect(await stop(t.generate({ env: { PATH: join(t.tmp, 'vuota') } }))).toBe(
      'agy is not installed: install the Antigravity CLI, then run agy and log in to the Google account of your AI subscription',
    )
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
  })

  it('test_a_logged_out_agy_stops_in_one_line_without_waiting', async () => {
    const started = performance.now()
    const loggedOut = 'agy is not logged in: run agy and log in to the Google account of your AI subscription'
    expect(await stop(t.generate({ env: { FAKE_AGY_LOGGED_OUT: '1' } }))).toBe(loggedOut)
    expect(performance.now() - started).toBeLessThan(20_000)
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
    // Past its own wait for the login agy answers with this error.
    expect(await stop(t.generate({ env: { FAKE_AGY_ERROR: 'authentication failed or timed out' } }))).toBe(loggedOut)
  })

  it('test_an_exhausted_quota_stops_in_one_line', async () => {
    expect(await stop(t.generate({ env: { FAKE_AGY_ERROR: 'RESOURCE_EXHAUSTED: You have exhausted your quota' } }))).toBe(
      'agy: the quota of the Google AI subscription is used up (RESOURCE_EXHAUSTED: You have exhausted your quota): try again later',
    )
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
  })

  it('test_any_other_error_stops_in_one_line_with_the_answer_of_agy', async () => {
    expect(await stop(t.generate({ env: { FAKE_AGY_ERROR: 'model unavailable' } }))).toBe('agy did not draw forbici: model unavailable')
  })

  it('test_an_image_never_drawn_stops_in_one_line', async () => {
    expect(await stop(t.generate({ env: { FAKE_AGY_NOTHING: '1' } }))).toBe('agy did not draw forbici: Generated image.png')
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
  })

  it('test_a_drawn_image_is_never_taken_for_a_logged_out_agy', async () => {
    const image = await t.generate({ env: { FAKE_AGY_SAY: 'Done; earlier authentication failed once, retried' } })
    expect(readFileSync(image).toString('latin1')).toBe('\x89PNG agy')
  })

  it('test_an_image_that_is_a_link_is_never_read', async () => {
    const secret = join(t.tmp, 'secret.txt')
    writeFileSync(secret, 'not an image')
    expect(await stop(t.generate({ env: { FAKE_AGY_SYMLINK: secret } }))).toBe('agy did not draw forbici: Generated image.png')
    expect(existsSync(join(t.out, 'forbici.png'))).toBe(false)
  })

  it('test_past_its_print_timeout_agy_stops_with_the_timeout_line', async () => {
    // agy stops at its own --print-timeout, before the wait of forge-media-gen, which has headroom.
    t.timeouts = { ...TIMEOUTS, image: 1 }
    expect(await stop(t.generate({ env: { FAKE_AGY_SLEEP: '1.5', FAKE_AGY_ERROR: 'print timeout exceeded' } }))).toBe('agy did not finish in 0 minutes: run it again later')
    const [call] = t.agyCalls()
    expect(call!.args[call!.args.indexOf('--print-timeout') + 1]).toBe('1s')
  })

  it('test_an_agy_that_never_answers_is_stopped_past_the_headroom', async () => {
    t.timeouts = { ...TIMEOUTS, image: 1, agyHeadroom: 1 }
    const started = performance.now()
    expect(await stop(t.generate({ env: { FAKE_AGY_SLEEP: '30' } }))).toBe('agy did not finish in 0 minutes: run it again later')
    expect(performance.now() - started).toBeLessThan(20_000)
  })
})

describe('SeveralImageProvidersTest', () => {
  let t: Fixture
  beforeEach(() => void (t = new Fixture('\n[providers]\nimages = ["agy", "codex"]\n')))
  afterEach(() => t.cleanup())

  it('test_the_first_declared_provider_draws_by_default', async () => {
    expect(readFileSync(await t.generate()).toString('latin1')).toBe('\x89PNG agy')
    expect([t.agyCalls().length, t.calls().length]).toEqual([1, 0])
  })

  it('test_another_declared_provider_draws_when_chosen_for_the_run', async () => {
    expect(readFileSync(await t.generate({ provider: 'codex' })).toString('latin1')).toBe('\x89PNG fake')
    expect([t.agyCalls().length, t.calls().length]).toEqual([0, 1])
  })

  it('test_an_undeclared_provider_stops_in_one_line_before_spending', async () => {
    expect(await stop(t.generate({ provider: 'openai-compatible' }))).toBe(
      '«openai-compatible» is not an Image Provider of this project: providers.images of reelforge.toml declares agy, codex',
    )
    expect([t.agyCalls(), t.calls()]).toEqual([[], []])
  })

  it('test_a_failing_provider_never_falls_through_to_the_next', async () => {
    await stop(t.generate({ env: { FAKE_AGY_ERROR: 'RESOURCE_EXHAUSTED' } }))
    expect(t.calls()).toEqual([])
  })
})

describe('OneImageProviderTest', () => {
  let t: Fixture
  beforeEach(() => void (t = new Fixture()))
  afterEach(() => t.cleanup())

  it('test_codex_draws_and_another_provider_is_undeclared', async () => {
    expect(readFileSync(await t.generate()).toString('latin1')).toBe('\x89PNG fake')
    expect(await stop(t.generate({ provider: 'agy' }))).toBe('«agy» is not an Image Provider of this project: providers.images of reelforge.toml declares codex')
    expect(t.agyCalls()).toEqual([])
  })
})

