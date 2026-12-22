/**
 * How Python writes and adds floats, for the reports that must read as ReelForge's did: `repr`,
 * `f"{x:.Nf}"`, `f"{x:.0%}"`, `f"{x:g}"`, `round(x, n)` and `sum()`. JavaScript differs on exact
 * ties (Python rounds them to even, `toFixed` away from zero), on whole floats (`-15.0` against
 * `-15`), on infinities and on the switch to exponents; Python's `sum()` of floats is compensated
 * (Neumaier) since 3.12.
 */

/** `f"{x:.<digits>f}"`: the exact value of the double, ties to even. */
export function fixed(x: number, digits: number): string {
  if (Number.isNaN(x)) return 'nan'
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf'
  const negative = x < 0 || Object.is(x, -0)
  const [mantissa, exponent] = decompose(Math.abs(x))
  // The value is mantissa × 2^exponent; scaled = value × 10^digits, rounded half to even.
  let numerator = mantissa * 10n ** BigInt(digits)
  let scaled: bigint
  if (exponent >= 0) {
    scaled = numerator << BigInt(exponent)
  } else {
    const denominator = 1n << BigInt(-exponent)
    scaled = numerator / denominator
    const twice = (numerator % denominator) * 2n
    if (twice > denominator || (twice === denominator && scaled % 2n === 1n)) scaled += 1n
  }
  numerator = scaled
  let text = numerator.toString().padStart(digits + 1, '0')
  if (digits > 0) text = `${text.slice(0, -digits)}.${text.slice(-digits)}`
  return (negative ? '-' : '') + text
}

/** `f"{x:.<digits>%}"`: x × 100 (in double arithmetic, as Python does), then `%`. */
export function percent(x: number, digits = 0): string {
  return `${fixed(x * 100, digits)}%`
}

/** `round(x, digits)`: the correctly rounded value, ties to even. */
export function round(x: number, digits: number): number {
  if (!Number.isFinite(x)) return x
  return Number(fixed(x, digits))
}

/** `repr(x)`: the shortest digits that read back as x, written the way Python writes them. */
export function repr(x: number): string {
  if (Number.isNaN(x)) return 'nan'
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf'
  if (x === 0) return Object.is(x, -0) ? '-0.0' : '0.0'
  const [digits, exponent] = shortest(x)
  const sign = x < 0 ? '-' : ''
  if (exponent < -4 || exponent >= 16) return sign + scientific(digits, exponent)
  return sign + positional(digits, exponent, true)
}

/** `f"{x:g}"`: six significant digits, trailing zeros dropped, exponent outside [-4, 6). */
export function general(x: number): string {
  if (Number.isNaN(x)) return 'nan'
  if (!Number.isFinite(x)) return x < 0 ? '-inf' : 'inf'
  if (x === 0) return Object.is(x, -0) ? '-0' : '0'
  const sign = x < 0 || Object.is(x, -0) ? '-' : ''
  const [rounded, exponent] = significant(Math.abs(x), 6)
  const digits = rounded.replace(/0+$/, '') || '0'
  if (exponent < -4 || exponent >= 6) return sign + scientific(digits, exponent)
  return sign + positional(digits, exponent, false)
}

/** `sum(values)` of floats: Neumaier's compensated sum, as Python 3.12 and later add them. */
export function sum(values: Iterable<number>): number {
  // CPython's float path of sum() (Python/bltinmodule.c), step for step.
  let total = 0
  let compensation = 0
  for (const value of values) {
    const next = total + value
    if (Math.abs(total) >= Math.abs(value)) compensation += total - next + value
    else compensation += value - next + total
    total = next
  }
  return compensation !== 0 && Number.isFinite(compensation) ? total + compensation : total
}

/** The integer mantissa and the binary exponent of a finite positive double. */
function decompose(x: number): [bigint, number] {
  if (x === 0) return [0n, 0]
  const view = new DataView(new ArrayBuffer(8))
  view.setFloat64(0, x)
  const bits = view.getBigUint64(0)
  const biased = Number((bits >> 52n) & 0x7ffn)
  const fraction = bits & ((1n << 52n) - 1n)
  if (biased === 0) return [fraction, -1074]
  return [fraction | (1n << 52n), biased - 1075]
}

/** The shortest round-trip digits of x (no sign, no dot) and its decimal exponent. */
function shortest(x: number): [string, number] {
  const [mantissa, exponent] = Math.abs(x).toExponential().split('e') as [string, string]
  return [mantissa.replace('.', ''), Number(exponent)]
}

/** The first `count` significant digits of x, correctly rounded half to even, and the
 * decimal exponent of the first of them. */
function significant(x: number, count: number): [string, number] {
  let exponent = Number(x.toExponential().split('e')[1])
  // Round to `count` digits: the digits of x × 10^(count - 1 - exponent).
  let digits = fixedDigits(x, count - 1 - exponent)
  if (digits.length > count) {
    // 9.999995 → 10.0000: one digit more, the exponent moves.
    exponent += 1
    digits = fixedDigits(x, count - 1 - exponent)
  }
  return [digits.padStart(count, '0'), exponent]
}

/** The digits of x rounded half to even at 10^-places (places may be negative). */
function fixedDigits(x: number, places: number): string {
  if (places >= 0) return fixed(x, places).replace('.', '').replace(/^0+(?=\d)/, '')
  const factor = 10n ** BigInt(-places)
  const [mantissa, exponent] = decompose(x)
  const numerator = exponent >= 0 ? mantissa << BigInt(exponent) : mantissa
  const denominator = (exponent >= 0 ? 1n : 1n << BigInt(-exponent)) * factor
  let quotient = numerator / denominator
  const twice = (numerator % denominator) * 2n
  if (twice > denominator || (twice === denominator && quotient % 2n === 1n)) quotient += 1n
  return quotient.toString()
}

function scientific(digits: string, exponent: number): string {
  const mantissa = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits
  const sign = exponent < 0 ? '-' : '+'
  return `${mantissa}e${sign}${String(Math.abs(exponent)).padStart(2, '0')}`
}

/** Digits d1 d2 … with the first at 10^exponent, positionally; `point` keeps a ".0". */
function positional(digits: string, exponent: number, point: boolean): string {
  let whole: string
  let fraction: string
  if (exponent < 0) {
    whole = '0'
    fraction = '0'.repeat(-exponent - 1) + digits
  } else if (digits.length <= exponent + 1) {
    whole = digits + '0'.repeat(exponent + 1 - digits.length)
    fraction = ''
  } else {
    whole = digits.slice(0, exponent + 1)
    fraction = digits.slice(exponent + 1)
  }
  if (fraction) return `${whole}.${fraction}`
  return point ? `${whole}.0` : whole
}
