/**
 * Images in and out, through sharp: decoded to raw 8-bit pixels as Pillow's
 * `Image.open(…).convert("RGB" | "RGBA")` gives them (embedded colour profiles ignored, as Pillow
 * ignores them, no rotation from EXIF), and written as PNG. Every other pixel operation is done
 * in TypeScript on the raw arrays.
 */

import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import type { Bytes } from './pillow.ts'

/** The pixels of the image file `path` with `channels` channels (3: RGB, 4: RGBA); rejects when
 * it is not an image sharp can read. */
export async function read(path: string, channels: 3 | 4): Promise<Bytes> {
  const { data, info } = await sharp(path, { ignoreIcc: true }).raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true })
  return converted({ width: info.width, height: info.height, channels: info.channels, data: new Uint8Array(data.buffer, data.byteOffset, data.length) }, channels)
}

/** The pixels of the image file `path` in grey, as Pillow's `convert("L")`: a grey image as it
 * is, colours by ITU-R 601-2 luma in Pillow's fixed point. */
export async function readGrey(path: string): Promise<Bytes> {
  const { data, info } = await sharp(path, { ignoreIcc: true }).raw({ depth: 'uchar' }).toBuffer({ resolveWithObject: true })
  const { width, height, channels } = info
  const out = new Uint8Array(width * height)
  for (let i = 0; i < width * height; i++) {
    const at = i * channels
    out[i] = channels <= 2 ? data[at]! : (data[at]! * 19595 + data[at + 1]! * 38470 + data[at + 2]! * 7471 + 0x8000) >> 16
  }
  return { width, height, channels: 1, data: out }
}

/** Pillow's convert between L, LA, RGB and RGBA: grey copied to each colour, alpha dropped or
 * made opaque. */
export function converted(image: Bytes, channels: 3 | 4): Bytes {
  if (image.channels === channels) return image
  const { width, height } = image
  const out = new Uint8Array(width * height * channels)
  const from = image.channels
  const grey = from <= 2
  const alpha = from === 2 || from === 4
  for (let i = 0; i < width * height; i++) {
    const at = i * from
    for (let b = 0; b < 3; b++) out[i * channels + b] = image.data[at + (grey ? 0 : b)]!
    if (channels === 4) out[i * channels + 3] = alpha ? image.data[at + from - 1]! : 255
  }
  return { width, height, channels, data: out }
}

/** The width and height of an image file, from its header. */
export async function size(path: string): Promise<[number, number]> {
  const found = await sharp(path).metadata()
  return [found.width!, found.height!]
}

/** The image written as a PNG at `path` (RGB, RGBA or grey, as its channels say). */
export async function writePng(path: string, image: Bytes): Promise<void> {
  await sharp(Buffer.from(image.data.buffer, image.data.byteOffset, image.data.length), {
    raw: { width: image.width, height: image.height, channels: image.channels as 1 | 2 | 3 | 4 },
  })
    .png()
    .toFile(path)
}

/** The width and height of a PNG from its header, or null when the file is not a PNG. */
export function pngSize(path: string): [number, number] | null {
  const head = readFileSync(path).subarray(0, 24)
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  if (head.length < 24 || !head.subarray(0, 8).equals(signature) || head.subarray(12, 16).toString('latin1') !== 'IHDR') return null
  return [head.readUInt32BE(16), head.readUInt32BE(20)]
}
