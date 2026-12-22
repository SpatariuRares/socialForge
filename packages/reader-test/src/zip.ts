/**
 * The finalists.zip of the reader test, byte for byte as Python's zipfile writes it (3.14, a
 * seekable file): every member ZIP_DEFLATED at zlib's default level with the fixed time
 * 2026-01-01 00:00:00, Unix as the system that made it, permissions 0o600, no data descriptor, no
 * comment, no zip64 (the readings are far below 4 GiB). The deflate stream is pako 2.2.0's, a
 * port of zlib 1.2 that gives the same bytes as the zlib of Python; Node's own zlib (Chromium's)
 * does not. A member may carry its own time and mode, as `ZipFile.write` takes them from the file
 * on disk (packages/content writes the delivery zip so).
 */

import pako from 'pako'

/** 2026-01-01 00:00:00 as MS-DOS date and time. */
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1
const DOS_TIME = 0
const DEFLATED = 8
const VERSION = 20
const UNIX = 3
const EXTERNAL = (0o600 << 16) >>> 0
const UTF8 = 0x800

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A member of the archive: its name and its bytes; `date` (year, month, day, hour, minute,
 * second, ZipInfo.date_time) and `mode` (st_mode) when they are not the fixed ones. */
export interface Member {
  name: string
  data: Uint8Array
  date?: readonly [number, number, number, number, number, number]
  mode?: number
}

function dos(date: Member['date']): [number, number] {
  if (date === undefined) return [DOS_DATE, DOS_TIME]
  const [year, month, day, hour, minute, second] = date
  return [((year - 1980) << 9) | (month << 5) | day, (hour << 11) | (minute << 5) | Math.floor(second / 2)]
}

/** The bytes of the archive of `members`, in their order. */
export function zipped(members: readonly Member[]): Buffer {
  const parts: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const { name, data, date, mode } of members) {
    const [dosDate, dosTime] = dos(date)
    const external = mode === undefined ? EXTERNAL : ((mode & 0xffff) << 16) >>> 0
    const encoded = Buffer.from(name, 'utf8')
    // zipfile marks a name as UTF-8 only when it is not ASCII.
    const flags = /^[\x00-\x7f]*$/.test(name) ? 0 : UTF8
    const compressed = Buffer.from(pako.deflateRaw(data, { level: 6 }))
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(VERSION, 4)
    local.writeUInt16LE(flags, 6)
    local.writeUInt16LE(DEFLATED, 8)
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(compressed.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(encoded.length, 26)
    local.writeUInt16LE(0, 28)
    parts.push(local, encoded, compressed)
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50, 0)
    entry.writeUInt8(VERSION, 4)
    entry.writeUInt8(UNIX, 5)
    entry.writeUInt16LE(VERSION, 6)
    entry.writeUInt16LE(flags, 8)
    entry.writeUInt16LE(DEFLATED, 10)
    entry.writeUInt16LE(dosTime, 12)
    entry.writeUInt16LE(dosDate, 14)
    entry.writeUInt32LE(crc, 16)
    entry.writeUInt32LE(compressed.length, 20)
    entry.writeUInt32LE(data.length, 24)
    entry.writeUInt16LE(encoded.length, 28)
    entry.writeUInt16LE(0, 30)
    entry.writeUInt16LE(0, 32)
    entry.writeUInt16LE(0, 34)
    entry.writeUInt16LE(0, 36)
    entry.writeUInt32LE(external, 38)
    entry.writeUInt32LE(offset, 42)
    central.push(entry, encoded)
    offset += local.length + encoded.length + compressed.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(members.length, 8)
  end.writeUInt16LE(members.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...parts, directory, end])
}
