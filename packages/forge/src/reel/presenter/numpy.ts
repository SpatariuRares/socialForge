/**
 * The few numpy operations the presenter code leans on, computed as numpy 2 computes them so the
 * numbers come out the same: the pairwise sums of `sum` and `mean` (in float64 or in float32),
 * `cumsum`, `median`, `linspace` and `geomspace`, and Python's `round()` of a float to an int.
 */

const BLOCK = 128

/** numpy's pairwise summation (`@TYPE@_pairwise_sum`) of `n` values from `start`, by `stride`;
 * in float32 when `single`. */
export function pairwise(data: ArrayLike<number>, start: number, n: number, stride = 1, single = false): number {
  const add = single ? (a: number, b: number) => Math.fround(a + b) : (a: number, b: number) => a + b
  if (n < 8) {
    let res = single ? Math.fround(0) : 0
    for (let i = 0; i < n; i++) res = add(res, data[start + i * stride]!)
    return res
  }
  if (n <= BLOCK) {
    const r = new Array<number>(8)
    for (let j = 0; j < 8; j++) r[j] = data[start + j * stride]!
    let i = 8
    for (; i < n - (n % 8); i += 8) for (let j = 0; j < 8; j++) r[j] = add(r[j]!, data[start + (i + j) * stride]!)
    let res = add(add(add(r[0]!, r[1]!), add(r[2]!, r[3]!)), add(add(r[4]!, r[5]!), add(r[6]!, r[7]!)))
    for (; i < n; i++) res = add(res, data[start + i * stride]!)
    return res
  }
  let half = Math.floor(n / 2)
  half -= half % 8
  return add(pairwise(data, start, half, stride, single), pairwise(data, start + half * stride, n - half, stride, single))
}

/** `a.sum()` of a contiguous array. */
export function sum(data: ArrayLike<number>, single = false): number {
  return pairwise(data, 0, data.length, 1, single)
}

/** `a.mean()` of a contiguous array (float32 stays float32). */
export function mean(data: ArrayLike<number>, single = false): number {
  const total = sum(data, single)
  return single ? Math.fround(total / data.length) : total / data.length
}

/** `np.median` of numbers (the mean of the two middle ones for an even count). */
export function median(values: number[]): number {
  const sorted = Float64Array.from(values).sort()
  const n = sorted.length
  const middle = n >> 1
  return n % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/** `np.linspace(start, stop, num)`. */
export function linspace(start: number, stop: number, num: number): number[] {
  const div = num - 1
  const delta = stop - start
  const out: number[] = []
  const step = delta / div
  for (let i = 0; i < num; i++) out.push((step === 0 ? (i / div) * delta : i * step) + start)
  if (num > 1) out[num - 1] = stop
  return out
}

/** `np.geomspace(start, stop, num)` of positive numbers: 10 to the powers of the linspace of
 * their logarithms, its ends the numbers themselves. */
export function geomspace(start: number, stop: number, num: number): number[] {
  const out = linspace(log10(start), log10(stop), num).map((y) => Math.pow(10, y))
  out[0] = start
  if (num > 1) out[num - 1] = stop
  return out
}

/** Python's `round(x)` of a float: the nearest integer, ties to even. */
export function pyround(x: number): number {
  const floor = Math.floor(x)
  const diff = x - floor
  if (diff > 0.5) return floor + 1
  if (diff < 0.5) return floor
  return floor % 2 === 0 ? floor : floor + 1
}

// log10, correctly rounded as the platform's libm gives it to numpy (JavaScript's Math.log10 is
// off by one unit in the last place on a few inputs): computed in 256-bit fixed point.
const BITS = 256n
const ONE_FIXED = 1n << BITS

/** ln(m) for m in [1, 2), from its fixed-point numerator: 2 atanh((m - 1) / (m + 1)). */
function lnFixed(m: bigint): bigint {
  const z = ((m - ONE_FIXED) << BITS) / (m + ONE_FIXED)
  const z2 = (z * z) >> BITS
  let term = z
  let total = 0n
  for (let k = 1n; term !== 0n; k += 2n) {
    total += term / k
    term = (term * z2) >> BITS
  }
  return 2n * total
}

const LN2 = lnFixed(2n * ONE_FIXED - 1n) + 0n // ln(2 - 2^-256), within one unit of ln 2
const LN10 = 3n * LN2 + lnFixed((10n * ONE_FIXED) / 8n)

/** The double nearest to n / 2^BITS, ties to even. */
function toDouble(n: bigint): number {
  const negative = n < 0n
  if (negative) n = -n
  if (n === 0n) return 0
  const length = n.toString(2).length
  const shift = length - 53
  let q: bigint
  if (shift > 0) {
    q = n >> BigInt(shift)
    const rest = n - (q << BigInt(shift))
    const half = 1n << BigInt(shift - 1)
    if (rest > half || (rest === half && (q & 1n) === 1n)) q += 1n
  } else {
    q = n << BigInt(-shift)
  }
  const value = Number(q) * 2 ** (shift - Number(BITS))
  return negative ? -value : value
}

/** `np.log10(x)` of a positive finite float. */
export function log10(x: number): number {
  if (x === 1) return 0
  let exponent = Math.floor(Math.log2(x))
  if (2 ** exponent > x) exponent -= 1
  if (2 ** (exponent + 1) <= x) exponent += 1
  const mantissa = x / 2 ** exponent // exact: a power of two
  const [whole, frac] = [BigInt(Math.floor(mantissa * 2 ** 52)), 52n]
  const m = (whole << (BITS - frac))
  const ln = lnFixed(m) + BigInt(exponent) * LN2
  return toDouble((ln << BITS) / LN10)
}
