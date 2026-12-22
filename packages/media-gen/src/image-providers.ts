/**
 * The Image Providers (ReelForge's images.py adapters): `codex`, logged in with the user's ChatGPT
 * account, no paid API; `agy`, the Antigravity CLI logged in with the user's Google AI
 * subscription, no paid API either; `openai-compatible`, a server with the OpenAI images API and
 * the settings of [images.openai-compatible], its key from the credential store or the
 * environment (credentials.ts). The CLIs are found by tools.ts and never bundled.
 */

import { lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { py, pyjson, registry as projectRegistry } from '@social-forge/project'
import type { Context } from './context.ts'
import { secret } from './credentials.ts'
import { MediaGenError } from './errors.ts'
import { decodeReplace, HttpFailure, send, words, type HttpRequest } from './http.ts'
import { guessType, multipart } from './multipart.ts'
import { capture } from './process.ts'
import type { DrawJob, ImageProvider } from './registry.ts'

/** The file Codex and agy save, one per image. */
export const DRAWN = 'image.png'
/** The keys `codex exec` would use instead of the ChatGPT login, paying for each image. */
export const API_KEYS = ['OPENAI_API_KEY', 'CODEX_API_KEY']
export const LOGGED_IN = 'Logged in using ChatGPT'
/** The keys agy could use instead of the Google login, paying for each image. */
export const GOOGLE_API_KEYS = ['GEMINI_API_KEY', 'GOOGLE_API_KEY']
/** What a logged-out agy writes on stderr before it waits for a login in the browser. */
export const AGY_LOGIN = 'Authentication required'
/** The error of agy -p --output-format json when it has no login. */
export const AGY_LOGGED_OUT = 'authentication failed'
/** The words of an agy error about a used-up quota. */
export const QUOTA = /quota|RESOURCE_EXHAUSTED|rate.?limit|usage limit|\b429\b/i

export const CODEX_MISSING = 'Codex is not installed: npm install -g @openai/codex, then codex login'
export const AGY_MISSING = 'agy is not installed: install the Antigravity CLI, then run agy and log in to the Google account of your AI subscription'

/** What Codex and agy are asked: one image from `prompt` with their built-in image tool, then
 * `save` (where the image goes). */
export function request(prompt: string, save: string): string {
  return (
    'Use your built-in image generation tool to create ONE image. Do not write code and do ' +
    `not call any API.\n\n${prompt}\n\nWhen the image is generated, ${save}.`
  )
}

/** The environment without the API `keys`: the CLI can only use the subscription login. */
export function without(env: NodeJS.ProcessEnv, keys: string[]): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([key]) => !keys.includes(key)))
}

/** The image saved in `folder` as DRAWN; null if there is none, or if it is a link, which could
 * point at any file of the user. */
export function drawn(folder: string): Uint8Array | null {
  const file = join(folder, DRAWN)
  try {
    const stat = lstatSync(file)
    if (stat.isSymbolicLink() || !stat.isFile()) return null
  } catch {
    return null
  }
  return readFileSync(file)
}

/** The line of a provider that did not finish in time. */
export const late = (who: string, timeout: number): string => `${who} did not finish in ${Math.floor(timeout / 60)} minutes: run it again later`

/** The line of a provider that drew no image `name`, followed by its `answer`. */
export const notDrawn = (who: string, name: string, answer: string): string => `${who} did not draw ${name}:${answer}`

async function find(context: Context, tool: 'codex' | 'agy', missing: string): Promise<string> {
  const found = await context.tools(tool)
  if (!found) throw new MediaGenError(missing)
  return found
}

/** Codex logged in to the ChatGPT account: with an API key each image would be paid for. */
async function checkLogin(codex: string, context: Context, cwd: string): Promise<void> {
  let status
  try {
    status = await capture(codex, ['login', 'status'], { cwd, env: context.env, timeout: context.timeouts.login })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new MediaGenError(CODEX_MISSING)
    throw error
  }
  if (status.late) throw new MediaGenError('codex login status does not answer: check Codex and run it again')
  if (status.code !== 0 || !(status.stdout + status.stderr).includes(LOGGED_IN)) {
    throw new MediaGenError('Codex is not logged in to a ChatGPT account: run codex login and pick ChatGPT')
  }
}

export const codex: ImageProvider = {
  kind: 'images',
  name: 'codex',
  settings: null,
  async draw(job: DrawJob, context) {
    const cwd = job.cwd
    const binary = await find(context, 'codex', CODEX_MISSING)
    await checkLogin(binary, context, cwd)
    const tmp = context.temporary()
    try {
      const asked = request(job.prompt, `copy it into the current directory as ${DRAWN}`)
      const args = ['exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', tmp, asked, ...job.references.flatMap((reference) => ['-i', reference])]
      const done = await capture(binary, args, { cwd, env: without(context.env, API_KEYS), timeout: context.timeouts.image })
      if (done.late) throw new MediaGenError(late('Codex', context.timeouts.image))
      const image = drawn(tmp)
      if (image === null) {
        const answer = py.splitlines(py.strip(done.stdout + done.stderr)).slice(-5).join('\n')
        throw new MediaGenError(notDrawn('Codex', job.name, '\n' + answer))
      }
      return image
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  },
}

export const agy: ImageProvider = {
  kind: 'images',
  name: 'agy',
  settings: null,
  async draw(job: DrawJob, context) {
    const cwd = job.cwd
    const timeout = context.timeouts.image
    const folder = context.temporary()
    let answer: string
    let loggedOut: boolean
    let wasLate: boolean
    try {
      const copies: string[] = []
      job.references.forEach((reference, index) => {
        const copy = join(folder, 'references', String(index + 1), basename(reference))
        mkdirSync(join(folder, 'references', String(index + 1)), { recursive: true })
        let data: Buffer
        try {
          data = readFileSync(resolve(cwd, reference))
        } catch (error) {
          throw new MediaGenError(py.oserror(error, reference))
        }
        writeFileSync(copy, data)
        copies.push(`references/${index + 1}/${basename(reference)}`)
      })
      const given = copies.length ? `Use these reference images: ${copies.join(', ')}.\n\n` : ''
      const asked = request(given + job.prompt, `save it as a PNG into the current directory as ${DRAWN}`)
      const binary = await find(context, 'agy', AGY_MISSING)
      const started = performance.now()
      let sawLogin = false
      let done
      try {
        done = await capture(binary, ['-p', asked, '--output-format', 'json', '--sandbox', '--print-timeout', `${timeout}s`], {
          cwd: folder,
          env: without(context.env, GOOGLE_API_KEYS),
          timeout: timeout + context.timeouts.agyHeadroom,
          watch: (line) => (line.includes(AGY_LOGIN) ? (sawLogin = true) : false),
        })
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new MediaGenError(AGY_MISSING)
        throw error
      }
      answer = done.stdout
      loggedOut = sawLogin
      wasLate = !loggedOut && (performance.now() - started) / 1000 >= timeout
      // A drawn image wins over any word of the answer.
      const image = drawn(folder)
      if (image !== null) return image
    } finally {
      rmSync(folder, { recursive: true, force: true })
    }
    if (loggedOut || answer.includes(AGY_LOGGED_OUT)) {
      throw new MediaGenError('agy is not logged in: run agy and log in to the Google account of your AI subscription')
    }
    if (wasLate) throw new MediaGenError(late('agy', timeout))
    let error: string
    try {
      const said = pyjson.loads(answer)
      if (!py.isDict(said)) throw new TypeError('not a dict')
      const value = [said.get('error'), said.get('response')].find((item) => py.truthy(item))
      error = value === undefined ? '' : py.str(value)
    } catch {
      error = answer
    }
    error = words(error)
    if (QUOTA.test(error)) throw new MediaGenError(`agy: the quota of the Google AI subscription is used up (${error}): try again later`)
    throw new MediaGenError(notDrawn('agy', job.name, ' ' + error))
  },
}

const EDITS = '/v1/images/edits'
const GENERATIONS = '/v1/images/generations'

/** The answer of the provider; stops with one line, starting with `where`. */
async function answer(request: HttpRequest, where: string, context: Context): Promise<Uint8Array> {
  const timeout = context.timeouts.image
  try {
    return await send(request, timeout, context.fetch)
  } catch (error) {
    if (!(error instanceof HttpFailure)) throw error
    const failure = error.failure
    if (failure.kind === 'http') throw new MediaGenError(`${where}: HTTP ${failure.status} ${words(decodeReplace(failure.body.slice(0, 300)))}`)
    if (failure.kind === 'timeout') throw new MediaGenError(`${where}: no answer in ${timeout} s`)
    if (failure.kind === 'unreachable') throw new MediaGenError(`${where}: unreachable (${failure.reason})`)
    throw new MediaGenError(`${where}: connection lost (${failure.reason})`)
  }
}

export const openaiCompatible: ImageProvider = {
  kind: 'images',
  name: 'openai-compatible',
  settings: projectRegistry.IMAGE_SETTINGS,
  async draw(job: DrawJob, context) {
    const cwd = job.cwd
    const settings = job.settings!
    const endpoint = job.references.length ? EDITS : GENERATIONS
    const where = `openai-compatible ${endpoint}`
    const found = await secret(settings.key_env!, 'images', job.root, context.keys)
    if (found.key === null) throw new MediaGenError(`${where}: ${found.missing}`)
    const fields: Array<[string, string]> = [
      ['model', settings.model!],
      ['prompt', job.prompt],
      ['n', '1'],
    ]
    if (settings.size) fields.push(['size', settings.size])
    let body: Uint8Array
    let type: string
    if (job.references.length) {
      const files = job.references.map((reference) => {
        let data: Buffer
        try {
          data = readFileSync(resolve(cwd, reference))
        } catch (error) {
          throw new MediaGenError(py.oserror(error, reference))
        }
        return { field: 'image[]', filename: basename(reference), type: guessType(basename(reference)), data }
      })
      ;[body, type] = multipart(fields, files)
    } else {
      const json = new Map<string, py.Py>(fields.map(([key, value]) => [key, key === 'n' ? 1n : value]))
      body = Buffer.from(py.dumps(json, undefined, true), 'utf8')
      type = 'application/json'
    }
    const asked: HttpRequest = {
      url: settings.url!.replace(/\/+$/, '') + endpoint,
      method: 'POST',
      headers: { Authorization: 'Bearer ' + found.key, 'Content-Type': type },
      body,
    }
    const said = await answer(asked, where, context)
    let link: string
    try {
      const data = pyjson.loads(decodeStrict(said))
      const image = item(item(data, 'data'), 0)
      const b64 = py.isDict(image) ? image.get('b64_json') : undefined
      if (py.isDict(image) && b64 !== undefined && py.truthy(b64)) return base64(b64)
      const url = item(image, 'url')
      if (typeof url !== 'string') throw new TypeError('no link')
      if (!url.startsWith('https://') && !url.startsWith('http://')) throw new TypeError(url)
      link = url
    } catch (error) {
      if (error instanceof MediaGenError) throw error
      throw new MediaGenError(`${where}: no image in the answer`)
    }
    // The link is not the API of the provider: it gets no key.
    return answer({ url: link, method: 'GET', headers: {} }, where, context)
  },
}

/** answer.decode() before json.loads: a UnicodeDecodeError is a ValueError. */
function decodeStrict(data: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(data)
}

/** value[key] of a list or a dict; TypeError, KeyError or IndexError as an Error. */
function item(value: py.Py | undefined, key: string | number): py.Py {
  if (typeof key === 'number') {
    if (!py.isList(value) || key >= value.length) throw new RangeError('index')
    return value[key]!
  }
  if (!py.isDict(value) || !value.has(key)) throw new RangeError('key')
  return value.get(key)!
}

/** base64.b64decode(value, validate=True). */
function base64(value: py.Py): Uint8Array {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value) || value.length % 4) throw new TypeError('not base64')
  return Buffer.from(value, 'base64')
}

/** The Image Providers, the default first. */
export const IMAGE_ADAPTERS: ImageProvider[] = [codex, openaiCompatible, agy]
