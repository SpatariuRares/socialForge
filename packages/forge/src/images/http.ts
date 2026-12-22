/**
 * The requests to the Providers that speak HTTP, through a `fetch` the caller gives (the global
 * one, or a fake in the tests: no network there). The failures come back sorted the way
 * ReelForge's urllib sorted them, for the one line each Provider writes: an HTTP error with its
 * status and body, a server that cannot be reached, no answer in time, a connection lost.
 */

import { constants } from 'node:os'

export interface HttpRequest {
  url: string
  method: 'GET' | 'POST'
  headers: Record<string, string>
  body?: Uint8Array
}

export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: Uint8Array; signal: AbortSignal; redirect: 'follow' }) => Promise<Response>

export type Failure =
  | { kind: 'http'; status: number; body: Uint8Array }
  | { kind: 'unreachable'; reason: string }
  | { kind: 'timeout' }
  | { kind: 'lost'; reason: string }

export class HttpFailure extends Error {
  readonly failure: Failure
  constructor(failure: Failure) {
    super(failure.kind)
    this.failure = failure
  }
}

// What str(OSError) says for the codes a connection meets, by platform (errno and strerror).
const STRERROR: Record<string, string> = {
  ECONNREFUSED: 'Connection refused',
  ECONNRESET: 'Connection reset by peer',
  EHOSTUNREACH: 'No route to host',
  ENETUNREACH: 'Network is unreachable',
  ETIMEDOUT: process.platform === 'linux' ? 'Connection timed out' : 'Operation timed out',
  EPIPE: 'Broken pipe',
  EADDRNOTAVAIL: "Can't assign requested address",
}

/** str(error) of the OSError behind a failed connection: "[Errno 61] Connection refused". */
export function oserror(code: string | undefined, message: string): string {
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return process.platform === 'linux' ? '[Errno -2] Name or service not known' : '[Errno 8] nodename nor servname provided, or not known'
  }
  const errno = code ? (constants.errno as Record<string, number>)[code] : undefined
  if (errno !== undefined && STRERROR[code!]) return `[Errno ${errno}] ${STRERROR[code!]}`
  return message
}

function cause(error: unknown): { code?: string; message: string } {
  let found = error as { cause?: unknown; code?: unknown; message?: unknown }
  for (let i = 0; i < 5 && found && typeof found === 'object'; i++) {
    if (typeof found.code === 'string') return { code: found.code, message: String(found.message ?? '') }
    if (!found.cause) break
    found = found.cause as typeof found
  }
  return { message: String((error as Error)?.message ?? error) }
}

const isTimeout = (error: unknown): boolean => (error as { name?: string })?.name === 'TimeoutError' || (error as { name?: string })?.name === 'AbortError'

/** The body of the answer to `request`, within `timeout` seconds; HttpFailure otherwise. A
 * status of 400 or more is a failure with its body, as urllib's HTTPError. */
export async function send(request: HttpRequest, timeout: number, fetcher: Fetch): Promise<Uint8Array> {
  const signal = AbortSignal.timeout(timeout * 1000)
  let answer: Response
  try {
    answer = await fetcher(request.url, { method: request.method, headers: request.headers, body: request.body, signal, redirect: 'follow' })
  } catch (error) {
    if (isTimeout(error)) throw new HttpFailure({ kind: 'timeout' })
    const { code, message } = cause(error)
    if (code === 'UND_ERR_SOCKET' || code === 'ECONNRESET' || code === 'UND_ERR_CLOSED') {
      throw new HttpFailure({ kind: 'lost', reason: code === 'ECONNRESET' ? oserror(code, message) : 'Remote end closed connection without response' })
    }
    throw new HttpFailure({ kind: 'unreachable', reason: oserror(code, message) })
  }
  let body: Uint8Array
  try {
    body = new Uint8Array(await answer.arrayBuffer())
  } catch (error) {
    if (isTimeout(error)) throw new HttpFailure({ kind: 'timeout' })
    const { code, message } = cause(error)
    throw new HttpFailure({ kind: 'lost', reason: oserror(code === 'UND_ERR_SOCKET' ? 'ECONNRESET' : code, message) })
  }
  if (answer.status >= 400) throw new HttpFailure({ kind: 'http', status: answer.status, body })
  return body
}

/** bytes.decode(errors="replace"). */
export const decodeReplace = (data: Uint8Array): string => new TextDecoder('utf-8', { fatal: false }).decode(data)

/** " ".join(text.split()): the words of a text with one space between them. */
export const words = (text: string): string => text.split(/[\s\u001c-\u001f\u0085]+/u).filter(Boolean).join(' ')

/** The global fetch, as a Fetch. */
// The body goes as a Blob: undici reads a typed array body once and detaches it, and a 401 answer
// makes it read the body again ("fetch failed" in place of the HTTP error).
export const globalFetch: Fetch = (url, init) => fetch(url, { ...init, body: init.body === undefined ? undefined : new Blob([init.body as Uint8Array<ArrayBuffer>]) })
