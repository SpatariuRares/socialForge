/** HTTP helpers every area of the server shares. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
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
