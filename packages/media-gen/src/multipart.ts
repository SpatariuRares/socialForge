/**
 * The multipart forms of the Provider requests, built byte for byte as ReelForge built them: the
 * fields, then the files, each part with its Content-Disposition, the boundary a random uuid4 hex.
 */

import { randomUUID } from 'node:crypto'

export interface FilePart {
  /** The name of the form field. */
  field: string
  filename: string
  type: string
  data: Uint8Array
}

/** A new boundary, as uuid.uuid4().hex. */
export const boundary = (): string => randomUUID().replaceAll('-', '')

/** The form of `fields` and `files`, and its content type. */
export function multipart(fields: Array<[string, string]>, files: FilePart[], separator: string = boundary()): [Uint8Array, string] {
  const chunks: Uint8Array[] = []
  const text = (value: string): void => void chunks.push(Buffer.from(value, 'utf8'))
  for (const [key, value] of fields) text(`--${separator}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`)
  for (const file of files) {
    text(`--${separator}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.filename}"\r\nContent-Type: ${file.type}\r\n\r\n`)
    chunks.push(file.data)
    text('\r\n')
  }
  text(`--${separator}--\r\n`)
  return [Buffer.concat(chunks), `multipart/form-data; boundary=${separator}`]
}

// mimetypes.guess_type of the images a reference can be, as Python's own table has them.
const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jpe': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.svg': 'image/svg+xml',
  '.ico': 'image/vnd.microsoft.icon',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.avif': 'image/avif',
}

/** mimetypes.guess_type(name)[0] or application/octet-stream. */
export function guessType(name: string): string {
  const dot = name.lastIndexOf('.')
  const suffix = dot > 0 ? name.slice(dot) : ''
  return TYPES[suffix] ?? TYPES[suffix.toLowerCase()] ?? 'application/octet-stream'
}
