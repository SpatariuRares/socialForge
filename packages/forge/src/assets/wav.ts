/**
 * A WAV file read as Python's `wave` module reads it (Wave_read): the RIFF chunks, the `fmt `
 * chunk of PCM or of WAVE_FORMAT_EXTENSIBLE with the PCM subformat, the `data` chunk; the same
 * errors, with the same words, for the lines that quote them.
 */

import { readFileSync } from 'node:fs'

/** wave.Error; an EOFError has no words (its message is empty). */
export class WaveError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'WaveError'
  }
}

export interface Wave {
  channels: number
  /** Bytes per sample. */
  sampleWidth: number
  rate: number
  frames: number
  /** The bytes of the frames, little-endian. */
  data: Buffer
}

const PCM = 0x0001
const EXTENSIBLE = 0xfffe
const SUBTYPE_PCM = Buffer.from([0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71])

const eof = (): WaveError => new WaveError('')

/** A bounded reader over the bytes of a chunk, as wave._Chunk. */
class Chunk {
  readonly name: Buffer
  readonly size: number
  private read_ = 0

  private readonly source: { read(n: number): Buffer }
  readonly align: boolean
  constructor(
    source: { read(n: number): Buffer },
    align = true,
  ) {
    this.source = source
    this.align = align
    this.name = source.read(4)
    if (this.name.length < 4) throw eof()
    const size = source.read(4)
    if (size.length < 4) throw eof()
    this.size = size.readUInt32LE(0)
  }

  read(n = -1): Buffer {
    if (this.read_ >= this.size) return Buffer.alloc(0)
    if (n < 0 || n > this.size - this.read_) n = this.size - this.read_
    const data = this.source.read(n)
    this.read_ += data.length
    if (this.read_ === this.size && this.align && this.size & 1) this.read_ += this.source.read(1).length
    return data
  }

  skip(): void {
    let n = this.size - this.read_
    if (this.align && this.size & 1) n += 1
    while (n > 0) {
      const step = Math.min(n, 1 << 20)
      const data = this.source.read(step)
      if (!data.length) throw eof()
      n -= data.length
      this.read_ += data.length
    }
  }
}

/** The frames of the WAV bytes `bytes`; WaveError with Python's words when it is not one. */
export function decode(bytes: Buffer): Wave {
  let at = 0
  const file = {
    read(n: number): Buffer {
      const data = bytes.subarray(at, Math.min(bytes.length, at + n))
      at += data.length
      return data
    },
  }
  const riff = new Chunk(file, true)
  if (!riff.name.equals(Buffer.from('RIFF'))) throw new WaveError('file does not start with RIFF id')
  if (!riff.read(4).equals(Buffer.from('WAVE'))) throw new WaveError('not a WAVE file')
  let fmt: { channels: number; rate: number; width: number } | null = null
  let data: Chunk | null = null
  for (;;) {
    let chunk: Chunk
    try {
      chunk = new Chunk(riff, true)
    } catch {
      break
    }
    const name = chunk.name.toString('latin1')
    if (name === 'fmt ') {
      fmt = readFmt(chunk)
    } else if (name === 'data') {
      if (!fmt) throw new WaveError('data chunk before fmt chunk')
      data = chunk
      break
    }
    chunk.skip()
  }
  if (!fmt || !data) throw new WaveError('fmt chunk and/or data chunk missing')
  const frameSize = fmt.channels * fmt.width
  const frames = Math.floor(data.size / frameSize)
  return { channels: fmt.channels, sampleWidth: fmt.width, rate: fmt.rate, frames, data: Buffer.from(data.read(frames * frameSize)) }
}

function readFmt(chunk: Chunk): { channels: number; rate: number; width: number } {
  const head = chunk.read(14)
  if (head.length < 14) throw eof()
  const tag = head.readUInt16LE(0)
  const channels = head.readUInt16LE(2)
  const rate = head.readUInt32LE(4)
  if (tag !== PCM && tag !== EXTENSIBLE) throw new WaveError(`unknown format: ${tag}`)
  const bits = chunk.read(2)
  if (bits.length < 2) throw eof()
  if (tag === EXTENSIBLE) {
    const extra = chunk.read(8)
    if (extra.length < 8) throw eof()
    const subformat = chunk.read(16)
    if (subformat.length < 16) throw eof()
    if (!subformat.equals(SUBTYPE_PCM)) throw new WaveError(`unknown extended format: ${uuidLe(subformat)}`)
  }
  const width = Math.floor((bits.readUInt16LE(0) + 7) / 8)
  if (!width) throw new WaveError('bad sample width')
  if (!channels) throw new WaveError('bad # of channels')
  return { channels, rate, width }
}

/** uuid.UUID(bytes_le=…) as text. */
function uuidLe(b: Buffer): string {
  const hex = (from: number, to: number, reverse: boolean): string => {
    const part = [...b.subarray(from, to)]
    return (reverse ? part.reverse() : part).map((x) => x.toString(16).padStart(2, '0')).join('')
  }
  return `${hex(0, 4, true)}-${hex(4, 6, true)}-${hex(6, 8, true)}-${hex(8, 10, false)}-${hex(10, 16, false)}`
}

/** The WAV file at `path`. */
export function read(path: string): Wave {
  return decode(readFileSync(path))
}
