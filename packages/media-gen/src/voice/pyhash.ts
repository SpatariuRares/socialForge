/**
 * Python's `hash(str)` with hash randomization off (PYTHONHASHSEED=0): SipHash-1-3 with a zero
 * key over the string's code units as CPython stores them (1, 2 or 4 bytes each, little-endian),
 * -1 written as -2. `voice take` names its files with it, as ReelForge's voice.py does; there
 * each process draws a new seed, here the names are always those of PYTHONHASHSEED=0.
 */

const MASK = (1n << 64n) - 1n

const rotate = (x: bigint, b: bigint): bigint => ((x << b) | (x >> (64n - b))) & MASK

/** SipHash-1-3 of `data` with the key (k0, k1), as CPython's pyhash.c computes it. */
export function siphash13(data: Uint8Array, k0 = 0n, k1 = 0n): bigint {
  let v0 = k0 ^ 0x736f6d6570736575n
  let v1 = k1 ^ 0x646f72616e646f6dn
  let v2 = k0 ^ 0x6c7967656e657261n
  let v3 = k1 ^ 0x7465646279746573n
  const round = (): void => {
    v0 = (v0 + v1) & MASK
    v2 = (v2 + v3) & MASK
    v1 = rotate(v1, 13n) ^ v0
    v3 = rotate(v3, 16n) ^ v2
    v0 = rotate(v0, 32n)
    v2 = (v2 + v1) & MASK
    v0 = (v0 + v3) & MASK
    v1 = rotate(v1, 17n) ^ v2
    v3 = rotate(v3, 21n) ^ v0
    v2 = rotate(v2, 32n)
  }
  let at = 0
  for (; data.length - at >= 8; at += 8) {
    let m = 0n
    for (let i = 7; i >= 0; i--) m = (m << 8n) | BigInt(data[at + i]!)
    v3 ^= m
    round()
    v0 ^= m
  }
  let tail = 0n
  for (let i = data.length - at - 1; i >= 0; i--) tail = (tail << 8n) | BigInt(data[at + i]!)
  const b = ((BigInt(data.length) << 56n) & MASK) | tail
  v3 ^= b
  round()
  v0 ^= b
  v2 ^= 0xffn
  round()
  round()
  round()
  return v0 ^ v1 ^ v2 ^ v3
}

/** The bytes CPython hashes for `text`: its code points in the narrowest of 1, 2 or 4 bytes. */
function storage(text: string): Uint8Array {
  const points = [...text].map((c) => c.codePointAt(0)!)
  const most = points.reduce((a, b) => Math.max(a, b), 0)
  const width = most < 256 ? 1 : most < 65536 ? 2 : 4
  const out = new Uint8Array(points.length * width)
  points.forEach((point, i) => {
    for (let k = 0; k < width; k++) out[i * width + k] = (point >> (8 * k)) & 0xff
  })
  return out
}

/** hash(text) with PYTHONHASHSEED=0. */
export function strHash(text: string): bigint {
  if (!text.length) return 0n
  let x = siphash13(storage(text))
  if (x >= 1n << 63n) x -= 1n << 64n
  return x === -1n ? -2n : x
}
