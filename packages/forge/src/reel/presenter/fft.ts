/**
 * The cross-correlation of a template over an image, through a 2D FFT: what mouths.py computes
 * with `np.fft.rfft2` and `irfft2`. The image is padded to powers of two, which leaves the
 * correlation at every position where the template fits unchanged (it never wraps around); the
 * image's transform is computed once and reused for every template.
 */

/** In-place radix-2 FFT of `n` complex values (`re`, `im`) from `offset`, by `stride`; the
 * inverse without its 1/n. */
function fft(re: Float64Array, im: Float64Array, offset: number, stride: number, n: number, inverse: boolean, cos: Float64Array, sin: Float64Array): void {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      const a = offset + i * stride
      const b = offset + j * stride
      let t = re[a]!
      re[a] = re[b]!
      re[b] = t
      t = im[a]!
      im[a] = im[b]!
      im[b] = t
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1
    const step = n / size
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step]!
        const wi = inverse ? sin[k * step]! : -sin[k * step]!
        const a = offset + (start + k) * stride
        const b = offset + (start + k + half) * stride
        const xr = re[b]! * wr - im[b]! * wi
        const xi = re[b]! * wi + im[b]! * wr
        re[b] = re[a]! - xr
        im[b] = im[a]! - xi
        re[a] = re[a]! + xr
        im[a] = im[a]! + xi
      }
    }
  }
}

function twiddles(n: number): [Float64Array, Float64Array] {
  const cos = new Float64Array(n / 2)
  const sin = new Float64Array(n / 2)
  for (let k = 0; k < n / 2; k++) {
    cos[k] = Math.cos((2 * Math.PI * k) / n)
    sin[k] = Math.sin((2 * Math.PI * k) / n)
  }
  return [cos, sin]
}

const plans = new Map<number, [Float64Array, Float64Array]>()

/** The FFT of the `re.length` complex values (`re`, `im`) in place, a power of two of them; the
 * inverse without its 1/n. The twiddles of each length are computed once. */
export function transform(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length
  if (n & (n - 1) || im.length !== n) throw new RangeError(`an FFT of ${n} values: a power of two, re and im alike`)
  let plan = plans.get(n)
  if (!plan) plans.set(n, (plan = twiddles(n)))
  fft(re, im, 0, 1, n, inverse, plan[0], plan[1])
}

const power = (n: number): number => {
  let p = 1
  while (p < n) p <<= 1
  return p
}

/** An image ready to be correlated with templates. */
export class Correlator {
  readonly rows: number
  readonly cols: number
  private readonly re: Float64Array
  private readonly im: Float64Array
  private readonly rowTwiddles: [Float64Array, Float64Array]
  private readonly colTwiddles: [Float64Array, Float64Array]

  readonly height: number
  readonly width: number
  constructor(
    data: ArrayLike<number>,
    height: number,
    width: number,
  ) {
    this.height = height
    this.width = width
    this.rows = power(height)
    this.cols = power(width)
    this.rowTwiddles = twiddles(this.cols)
    this.colTwiddles = twiddles(this.rows)
    this.re = new Float64Array(this.rows * this.cols)
    this.im = new Float64Array(this.rows * this.cols)
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) this.re[y * this.cols + x] = data[y * width + x]!
    this.transform(this.re, this.im, false)
  }

  private transform(re: Float64Array, im: Float64Array, inverse: boolean): void {
    const [rc, rs] = this.rowTwiddles
    const [cc, cs] = this.colTwiddles
    for (let y = 0; y < this.rows; y++) fft(re, im, y * this.cols, 1, this.cols, inverse, rc, rs)
    for (let x = 0; x < this.cols; x++) fft(re, im, x, this.cols, this.rows, inverse, cc, cs)
  }

  /** Σ image[dy + y, dx + x] × template[y, x] for every (dy, dx) where the template fits, row
   * by row. */
  products(template: ArrayLike<number>, th: number, tw: number): Float64Array {
    const re = new Float64Array(this.rows * this.cols)
    const im = new Float64Array(this.rows * this.cols)
    for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) re[y * this.cols + x] = template[y * tw + x]!
    this.transform(re, im, false)
    for (let i = 0; i < re.length; i++) {
      // image × conj(template)
      const ar = this.re[i]!
      const ai = this.im[i]!
      const br = re[i]!
      const bi = -im[i]!
      re[i] = ar * br - ai * bi
      im[i] = ar * bi + ai * br
    }
    this.transform(re, im, true)
    const outH = this.height - th + 1
    const outW = this.width - tw + 1
    const out = new Float64Array(outH * outW)
    const scale = this.rows * this.cols
    for (let y = 0; y < outH; y++) for (let x = 0; x < outW; x++) out[y * outW + x] = re[y * this.cols + x]! / scale
    return out
  }
}
