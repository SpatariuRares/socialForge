/** HTTP helpers every area of the server shares. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { extname } from 'node:path'

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
}

/**
 * The routes of one area. It answers the request and returns true, or
 * returns false to let the next area, then the web app, answer it.
 */
export type AreaRoutes = (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<boolean>

export async function sendFile(response: ServerResponse, filePath: string): Promise<void> {
  try {
    const body = await readFile(filePath)
    const type = contentTypes[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
    response.writeHead(200, { 'content-type': type })
    response.end(body)
  } catch {
    sendNotFound(response)
  }
}

/**
 * Send a media file, answering a `Range: bytes=` request with 206 and the
 * bytes asked for (a video seeks with them), 416 when none of them exist.
 * The file is streamed, never read whole.
 */
export async function sendMedia(request: IncomingMessage, response: ServerResponse, filePath: string): Promise<void> {
  let size: number
  try {
    size = (await stat(filePath)).size
  } catch {
    return sendNotFound(response)
  }
  const type = contentTypes[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
  const headers = { 'content-type': type, 'accept-ranges': 'bytes', 'cache-control': 'no-cache' }
  const range = byteRange(request.headers.range, size)
  if (range === 'unsatisfiable') {
    response.writeHead(416, { ...headers, 'content-range': `bytes */${size}` })
    return void response.end()
  }
  const [start, end] = range ?? [0, size - 1]
  response.writeHead(range ? 206 : 200, {
    ...headers,
    'content-length': String(Math.max(0, end - start + 1)),
    ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }),
  })
  if (request.method === 'HEAD' || size === 0) return void response.end()
  await pipeline(createReadStream(filePath, { start, end }), response)
}

/** The first range of a `bytes=` Range header within `size` bytes; undefined to send the whole file. */
function byteRange(header: string | undefined, size: number): [number, number] | 'unsatisfiable' | undefined {
  const match = /^bytes=(\d*)-(\d*)(?:,.*)?$/.exec(header?.trim() ?? '')
  if (!match || (match[1] === '' && match[2] === '')) return undefined
  if (match[1] === '') {
    const suffix = Number(match[2])
    if (suffix === 0 || size === 0) return 'unsatisfiable'
    return [Math.max(0, size - suffix), size - 1]
  }
  const start = Number(match[1])
  const end = match[2] === '' ? size - 1 : Math.min(Number(match[2]), size - 1)
  if (start >= size || end < start) return 'unsatisfiable'
  return [start, end]
}

export function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(body))
}

export function sendNotFound(response: ServerResponse): void {
  response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  response.end('Not found')
}

/** The JSON object a request sends, or undefined past `maxBody` bytes or for anything else. */
export async function readJsonBody(request: IncomingMessage, maxBody: number): Promise<Record<string, unknown> | undefined> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > maxBody) return undefined
    chunks.push(chunk as Buffer)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function isLoopback(address: string | undefined): boolean {
  return address === '::1' || address?.startsWith('127.') === true || address?.startsWith('::ffff:127.') === true
}

/** The Host values a request to this machine on `port` carries. */
export function loopbackHosts(port: number | undefined): Set<string> {
  return new Set(['127.0.0.1', 'localhost', '[::1]'].map((name) => `${name}:${port}`))
}

/**
 * Why a writing request is refused, or undefined when it may go on: it must
 * come from this machine (a loopback address), be addressed to a loopback
 * host name and come from no other web page than Studio's own. A page
 * elsewhere, even one whose name was rebound to 127.0.0.1, cannot make the
 * browser write. `what` names the routes in the messages (`Scheduling`).
 */
export function localWriteRefusal(request: IncomingMessage, what: string): string | undefined {
  if (!isLoopback(request.socket.remoteAddress)) return `${what} answers this machine only`
  const hosts = loopbackHosts(request.socket.localPort)
  if (!hosts.has(request.headers.host ?? '')) return `${what} answers a loopback host name only`
  const origin = request.headers.origin
  if (origin !== undefined && !hosts.has(hostOf(origin) ?? '')) return 'Cross-origin request'
  return undefined
}

/**
 * Refuses a writing request that sends JSON, answering it: 403 when
 * `localWriteRefusal` refuses it, 415 when it does not send
 * `application/json`. True when it was refused and answered.
 */
export function refuseJsonWrite(request: IncomingMessage, response: ServerResponse, what: string): boolean {
  const refused = localWriteRefusal(request, what)
  if (refused) {
    sendJson(response, 403, { error: refused })
    return true
  }
  if (!/^application\/json\b/.test(request.headers['content-type'] ?? '')) {
    sendJson(response, 415, { error: 'Send application/json' })
    return true
  }
  return false
}

/** The `host:port` of an http Origin, with the port written out. */
export function hostOf(origin: string): string | undefined {
  try {
    const url = new URL(origin)
    if (url.protocol !== 'http:') return undefined
    return `${url.hostname}:${url.port || '80'}`
  } catch {
    return undefined
  }
}
