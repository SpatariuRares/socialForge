import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'

/** The members of the zip archive `file` (no zip64, no encryption): what the tests read back. */
export function unzip(file: string): Array<{ name: string; data: Buffer }> {
  const bytes = readFileSync(file)
  const end = bytes.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  const count = bytes.readUInt16LE(end + 10)
  let at = bytes.readUInt32LE(end + 16)
  const found: Array<{ name: string; data: Buffer }> = []
  for (let n = 0; n < count; n++) {
    const size = bytes.readUInt32LE(at + 20)
    const nameLength = bytes.readUInt16LE(at + 28)
    const extra = bytes.readUInt16LE(at + 30)
    const comment = bytes.readUInt16LE(at + 32)
    const offset = bytes.readUInt32LE(at + 42)
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString('utf8')
    const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28)
    found.push({ name, data: inflateRawSync(bytes.subarray(start, start + size)) })
    at += 46 + nameLength + extra + comment
  }
  return found
}
