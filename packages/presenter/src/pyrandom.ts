/**
 * Python's `random.Random(seed)` for a string seed, and its `random()` and `uniform()`: the
 * Mersenne Twister (MT19937) seeded by `init_by_array` with the seed's UTF-8 bytes followed by
 * their SHA-512, read as one big-endian integer (random.seed, version 2), so the same seed draws
 * the same numbers as ReelForge.
 */

import { createHash } from 'node:crypto'

const N = 624
const M = 397

export class PyRandom {
  private readonly mt = new Uint32Array(N)
  private index = N + 1

  constructor(seed: string) {
    const bytes = Buffer.from(seed, 'utf8')
    const all = Buffer.concat([bytes, createHash('sha512').update(bytes).digest()])
    // The integer, big-endian, cut into 32-bit words from the least significant.
    let value = 0n
    for (const byte of all) value = (value << 8n) | BigInt(byte)
    const key: number[] = []
    while (value > 0n) {
      key.push(Number(value & 0xffffffffn))
      value >>= 32n
    }
    if (key.length === 0) key.push(0)
    this.byArray(key)
  }

  private genrand(s: number): void {
    const mt = this.mt
    mt[0] = s >>> 0
    for (let i = 1; i < N; i++) {
      const prev = mt[i - 1]! ^ (mt[i - 1]! >>> 30)
      mt[i] = (Math.imul(1812433253, prev) + i) >>> 0
    }
    this.index = N
  }

  private byArray(key: number[]): void {
    const mt = this.mt
    this.genrand(19650218)
    let i = 1
    let j = 0
    for (let k = Math.max(N, key.length); k > 0; k--) {
      const prev = mt[i - 1]! ^ (mt[i - 1]! >>> 30)
      mt[i] = ((mt[i]! ^ Math.imul(prev, 1664525)) + key[j]! + j) >>> 0
      i++
      j++
      if (i >= N) {
        mt[0] = mt[N - 1]!
        i = 1
      }
      if (j >= key.length) j = 0
    }
    for (let k = N - 1; k > 0; k--) {
      const prev = mt[i - 1]! ^ (mt[i - 1]! >>> 30)
      mt[i] = ((mt[i]! ^ Math.imul(prev, 1566083941)) - i) >>> 0
      i++
      if (i >= N) {
        mt[0] = mt[N - 1]!
        i = 1
      }
    }
    mt[0] = 0x80000000
  }

  private next(): number {
    const mt = this.mt
    if (this.index >= N) {
      for (let k = 0; k < N; k++) {
        const y = (mt[k]! & 0x80000000) | (mt[(k + 1) % N]! & 0x7fffffff)
        mt[k] = mt[(k + M) % N]! ^ (y >>> 1) ^ (y & 1 ? 0x9908b0df : 0)
      }
      this.index = 0
    }
    let y = mt[this.index++]!
    y ^= y >>> 11
    y ^= (y << 7) & 0x9d2c5680
    y ^= (y << 15) & 0xefc60000
    y ^= y >>> 18
    return y >>> 0
  }

  /** random(): a float in [0, 1) with 53 random bits. */
  random(): number {
    const a = this.next() >>> 5
    const b = this.next() >>> 6
    return (a * 67108864 + b) * (1 / 9007199254740992)
  }

  /** uniform(a, b) */
  uniform(a: number, b: number): number {
    return a + (b - a) * this.random()
  }

  /** getrandbits(k) for 0 <= k <= 32: the top k bits of the next 32-bit draw. */
  getrandbits(k: number): number {
    if (k < 0 || k > 32 || !Number.isInteger(k)) throw new RangeError('getrandbits takes 0 to 32 bits here')
    if (k === 0) return 0
    return k === 32 ? this.next() : this.next() >>> (32 - k)
  }

  /** choice(seq): one item, drawn as _randbelow_with_getrandbits draws its index. */
  choice<T>(seq: readonly T[]): T {
    const n = seq.length
    if (!n) throw new RangeError('Cannot choose from an empty sequence')
    const k = 32 - Math.clz32(n)
    let r = this.getrandbits(k)
    while (r >= n) r = this.getrandbits(k)
    return seq[r]!
  }
}
