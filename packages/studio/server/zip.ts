/**
 * A stored (uncompressed) ZIP written straight to a stream, one file at a
 * time, never whole in memory. The media Studio exports are JPEG and MP4,
 * already compressed, so deflate would cost time and save nothing; a stored
 * ZIP needs no dependency and every unzipper reads it.
 *
 * Each file is read twice: once for its CRC-32 and size, then into the
 * stream, so the local header carries them (no data descriptor, which some
 * readers refuse on stored entries). A file that changes between the two
 * reads fails the write instead of producing a corrupt archive.
 */
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { Writable } from 'node:stream'
import { crc32 } from 'node:zlib'

export interface ZipEntry {
  /** The name inside the archive, ASCII, no folders. */
  name: string
  /** The file to store. */
  path: string
}

/** Past this a ZIP needs ZIP64, which this writer does not write. */
const MAX_ZIP32 = 0xffffffff
const VERSION = 20

/** Write `entries` in order to `out` as one stored ZIP. Rejects when a file cannot be read, changes while written, or the archive would pass 4 GiB. */
export async function writeStoredZip(out: Writable, entries: ZipEntry[]): Promise<void> {
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const { mtime } = await stat(entry.path)
    const { crc, size } = await checksum(entry.path)
    const name = Buffer.from(entry.name, 'ascii')
    if (offset + 30 + name.length + size > MAX_ZIP32) throw new Error('The export is over 4 GiB.')
    const [time, date] = dosDateTime(mtime)
    const fields = { crc, size, time, date, name }
    await write(out, Buffer.concat([localHeader(fields), name]))
    let written = 0
    for await (const chunk of createReadStream(entry.path)) {
      written += (chunk as Buffer).length
      await write(out, chunk as Buffer)
    }
    if (written !== size) throw new Error(`${entry.name} changed while it was exported.`)
    central.push(Buffer.concat([centralHeader(fields, offset), name]))
    offset += 30 + name.length + size
  }
  const directory = Buffer.concat(central)
  await write(out, Buffer.concat([directory, endOfDirectory(entries.length, directory.length, offset)]))
}

interface Fields {
  crc: number
  size: number
  time: number
  date: number
  name: Buffer
}

function localHeader({ crc, size, time, date, name }: Fields): Buffer {
  const header = Buffer.alloc(30)
  header.writeUInt32LE(0x04034b50, 0)
  header.writeUInt16LE(VERSION, 4)
  header.writeUInt16LE(0, 6) // flags
  header.writeUInt16LE(0, 8) // stored
  header.writeUInt16LE(time, 10)
  header.writeUInt16LE(date, 12)
  header.writeUInt32LE(crc, 14)
  header.writeUInt32LE(size, 18)
  header.writeUInt32LE(size, 22)
  header.writeUInt16LE(name.length, 26)
  header.writeUInt16LE(0, 28)
  return header
}

function centralHeader({ crc, size, time, date, name }: Fields, offset: number): Buffer {
  const header = Buffer.alloc(46)
  header.writeUInt32LE(0x02014b50, 0)
  header.writeUInt16LE(VERSION, 4)
  header.writeUInt16LE(VERSION, 6)
  header.writeUInt16LE(0, 8)
  header.writeUInt16LE(0, 10)
  header.writeUInt16LE(time, 12)
  header.writeUInt16LE(date, 14)
  header.writeUInt32LE(crc, 16)
  header.writeUInt32LE(size, 20)
  header.writeUInt32LE(size, 24)
  header.writeUInt16LE(name.length, 28)
  // extra, comment, disk, internal and external attributes stay 0
  header.writeUInt32LE(offset, 42)
  return header
}

function endOfDirectory(count: number, size: number, offset: number): Buffer {
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(count, 8)
  end.writeUInt16LE(count, 10)
  end.writeUInt32LE(size, 12)
  end.writeUInt32LE(offset, 16)
  return end
}

async function checksum(path: string): Promise<{ crc: number; size: number }> {
  let crc = 0
  let size = 0
  for await (const chunk of createReadStream(path)) {
    crc = crc32(chunk as Buffer, crc)
    size += (chunk as Buffer).length
  }
  return { crc, size }
}

/** The MS-DOS time and date of a moment, local time, from 1980. */
function dosDateTime(moment: Date): [number, number] {
  const year = Math.max(moment.getFullYear(), 1980)
  const time = (moment.getHours() << 11) | (moment.getMinutes() << 5) | Math.floor(moment.getSeconds() / 2)
  const date = ((year - 1980) << 9) | ((moment.getMonth() + 1) << 5) | moment.getDate()
  return [time, date]
}

/** Write one chunk, waiting for the stream to drain when it asks to. */
function write(out: Writable, chunk: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    if (out.destroyed) return reject(new Error('The download was closed.'))
    if (out.write(chunk)) return resolve()
    const cleanup = () => {
      out.off('drain', onDrain)
      out.off('close', onClose)
    }
    const onDrain = () => (cleanup(), resolve())
    const onClose = () => (cleanup(), reject(new Error('The download was closed.')))
    out.once('drain', onDrain)
    out.once('close', onClose)
  })
}
