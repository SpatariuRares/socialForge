/** The server of the screen: the page and one socket, for this computer only. */
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readdir, readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { type WebSocket, WebSocketServer } from 'ws'
import { inItalian, Problem } from '../problem.ts'
import type { FromPage, ToPage } from '../types.ts'
import type { ScreenParts } from './parts.ts'
import { steadyClock } from './clock.ts'
import { type Recording, startRecording } from './recording.ts'

const PAGE = new URL('../../page/', import.meta.url)
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

/** The page that is recording, from its request to start until its take is on disk. */
interface Turn {
  page: WebSocket
  /** Null while the models load. */
  recording: Recording | null
  /** The take is being closed: whoever comes next waits instead of being refused. */
  leaving: boolean
  free: Promise<void>
}

export async function startServer(parts: ScreenParts, { port }: { port: number }): Promise<{ url: string; close(): Promise<void> }> {
  const files = await readPage()
  const server = createServer((request, response) => {
    if (!isLocal(request) || (request.headers.origin !== undefined && !isOwnOrigin(request))) {
      response.writeHead(403, { 'content-type': 'text/plain' }).end('Forbidden')
      return
    }
    const [path = ''] = (request.url ?? '/').split('?')
    const name = path === '/' ? 'index.html' : path.slice(1)
    const body = files.get(name)
    if (!body) {
      response.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
      return
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(name)],
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
      // The address of the socket is spelled out: not every browser counts it as 'self'.
      'content-security-policy': `default-src 'self'; connect-src 'self' ws://${request.headers.host}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    }).end(body)
  })

  const pages = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 })
  server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (request.url !== '/listen' || !isLocal(request) || !isOwnOrigin(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    pages.handleUpgrade(request, socket, head, greet)
  })

  let turn: Turn | null = null
  /** The last take of each page: an earlier one, whose director is still reading, must not speak over it. */
  const latest = new WeakMap<WebSocket, Turn>()

  function greet(page: WebSocket): void {
    page.on('error', () => page.terminate())
    page.on('close', () => leave(page))
    page.on('message', (data, isBinary) => {
      if (isBinary) {
        if (turn?.page === page) turn.recording?.feed(samplesOf(data as Buffer))
        return
      }
      const message = parse(String(data))
      if (message?.type === 'start') void start(page, message)
      if (message?.type === 'end' && turn?.page === page) void turn.recording?.end()
    })
    try {
      const { folder, drafts } = parts.drafts()
      say(page, { type: 'ready', folder, drafts: drafts.map(({ id, title }) => ({ id, title })), agent: parts.director?.agent ?? null })
    } catch (error) {
      say(page, { type: 'error', message: `Non riesco a leggere le bozze. ${inItalian(error)}` })
    }
  }

  async function start(page: WebSocket, request: Extract<FromPage, { type: 'start' }>): Promise<void> {
    while (turn?.leaving) await turn.free
    if (page.readyState !== page.OPEN) return
    if (turn) {
      if (turn.page !== page) say(page, { type: 'error', message: 'Un’altra pagina sta già registrando: finisci lì, poi riprova qui.' })
      return
    }
    const { promise: free, resolve: release } = Promise.withResolvers<void>()
    const mine: Turn = { page, recording: null, leaving: false, free }
    turn = mine
    latest.set(page, mine)
    const done = () => {
      turn = null
      release()
    }
    const onEnd = (finished: Promise<void>) => {
      mine.leaving = true
      void finished.then(done)
    }
    const sayMine = (message: ToPage) => {
      if (latest.get(page) === mine) say(page, message)
    }
    try {
      const draft = request.draft === null ? null : parts.drafts().drafts.find(({ id }) => id === request.draft)
      if (draft === undefined) throw new Problem(`there is no draft ${request.draft}`, 'Questa bozza non c’è più: ricarica la pagina.')
      mine.recording = await startRecording(parts, { draft, director: request.director, clock: steadyClock(), onEnd }, sayMine)
      if (mine.leaving || page.readyState !== page.OPEN) await mine.recording.end({ director: false })
      else say(page, { type: 'started', saving: draft?.title ?? null })
    } catch (error) {
      say(page, { type: 'error', message: `Non riesco a cominciare. ${inItalian(error)}` })
      done()
    }
  }

  /** Nobody is there to read the director's notes, so it is not asked. */
  function leave(page: WebSocket): void {
    if (turn?.page !== page) return
    turn.leaving = true
    void turn.recording?.end({ director: false })
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    async close() {
      const closed = new Promise((resolve) => server.close(resolve))
      if (turn) {
        say(turn.page, { type: 'error', message: 'Il prompter è stato chiuso dal terminale: la ripresa finisce qui.' })
        leave(turn.page)
        await turn.free
      }
      for (const page of pages.clients) page.terminate()
      server.closeAllConnections()
      await closed
    },
  }
}

async function readPage(): Promise<Map<string, Buffer>> {
  const names = (await readdir(PAGE)).filter((name) => extname(name) in TYPES)
  return new Map(await Promise.all(names.map(async (name) => [name, await readFile(new URL(name, PAGE))] as const)))
}

/** The names this server answers to. A page elsewhere can point its own name at this machine, not rename the request. */
function ownHosts(request: IncomingMessage): string[] {
  return ['127.0.0.1', 'localhost'].map((name) => `${name}:${request.socket.localPort}`)
}

function isLocal(request: IncomingMessage): boolean {
  return ownHosts(request).includes(request.headers.host ?? '')
}

function isOwnOrigin(request: IncomingMessage): boolean {
  return ownHosts(request).some((host) => request.headers.origin === `http://${host}`)
}

function say(page: WebSocket, message: ToPage): void {
  if (page.readyState === page.OPEN) page.send(JSON.stringify(message))
}

/** What the page asked; null when it is not one of its messages. */
function parse(text: string): FromPage | null {
  try {
    const { type, draft, director } = JSON.parse(text)
    if (type === 'end') return { type }
    if (type === 'start' && (draft === null || typeof draft === 'string')) return { type, draft, director: director === true }
  } catch {
    // Not JSON: nothing of ours.
  }
  return null
}

function samplesOf(bytes: Buffer): Float32Array {
  const samples = new Float32Array(bytes.length >> 1)
  for (let index = 0; index < samples.length; index++) samples[index] = bytes.readInt16LE(index * 2) / 32_768
  return samples
}
