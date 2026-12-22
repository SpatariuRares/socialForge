/**
 * Pillow's `Image.resize`, as ReelForge's presenter code calls it (Pillow 13): the separable
 * two-pass convolution of libImaging/Resample.c, step for step, so that the pixels come out the
 * same. 8-bit images ("L", "RGB", "RGBA") sum in 22-bit fixed point and clip through Pillow's
 * table; "RGBA" is premultiplied first and divided back after, as `Image.resize` does; float
 * images ("F") sum in doubles and store float32.
 */

/** An 8-bit image: `channels` bytes per pixel, rows top to bottom. */
export interface Bytes {
  width: number
  height: number
  channels: number
  data: Uint8Array
}

/** A float32 image, Pillow's mode "F". */
export interface Floats {
  width: number
  height: number
  data: Float32Array
}

export type Filter = 'bilinear' | 'bicubic' | 'lanczos'

interface Kernel {
  filter: (x: number) => number
  support: number
}

function sinc(x: number): number {
  if (x === 0) return 1
  x = x * Math.PI
  return Math.sin(x) / x
}

const KERNELS: Record<Filter, Kernel> = {
  bilinear: {
    filter: (x) => {
      if (x < 0) x = -x
      return x < 1 ? 1 - x : 0
    },
    support: 1,
  },
  bicubic: {
    filter: (x) => {
      const a = -0.5
      if (x < 0) x = -x
      // ((a + 2) x - (a + 3)) x x + 1 and (((x - 5) x + 8) x - 4) a, with the multiply-adds
      // fused as the compiled Pillow fuses them.
      if (x < 1) return fma(fma(a + 2, x, -(a + 3)) * x, x, 1)
      if (x < 2) return fma(fma(x - 5, x, 8), x, -4) * a
      return 0
    },
    support: 2,
  },
  lanczos: {
    filter: (x) => (-3 <= x && x < 3 ? sinc(x) * sinc(x / 3) : 0),
    support: 3,
  },
}


const SPLIT = 134217729 // 2^27 + 1, Veltkamp's splitter

/** a × b + c with one rounding, as the fused multiply-add the compiled Pillow uses on its float
 * sums: the product exact (Dekker), added in double-double, rounded once at the end. */
export function fma(a: number, b: number, c: number): number {
  const p = a * b
  let t = SPLIT * a
  const ah = t - (t - a)
  const al = a - ah
  t = SPLIT * b
  const bh = t - (t - b)
  const bl = b - bh
  const e = al * bl - (((p - ah * bh) - al * bh) - ah * bl)
  // a × b + c = s + err + e exactly; u + uerr = err + e exactly.
  const [s, err] = twoSum(p, c)
  const [u, uerr] = twoSum(err, e)
  const [r, rerr] = twoSum(s, u)
  // r is the exact s + u rounded; only when s + u fell on a tie does the rest, uerr, move it.
  if (uerr !== 0 && rerr !== 0 && Math.sign(uerr) === Math.sign(rerr) && r + 2 * rerr !== r) {
    const [, tie] = twoSum(r, 2 * rerr)
    if (tie === 0 && Math.abs(rerr) * 2 === Math.abs(r + 2 * rerr - r)) return r + 2 * rerr
  }
  return r
}

/** Knuth's two-sum: the rounded sum and its exact error. */
function twoSum(a: number, b: number): [number, number] {
  const s = a + b
  const v = s - a
  return [s, a - (s - v) + (b - v)]
}

const PRECISION_BITS = 32 - 8 - 2

interface Coefficients {
  size: number
  bounds: Int32Array
  kk: Float64Array
}

/** precompute_coeffs: per output pixel, its first input pixel, how many, and their weights. */
function coefficients(inSize: number, outSize: number, kernel: Kernel): Coefficients {
  const scale = inSize / outSize
  const filterscale = scale < 1 ? 1 : scale
  const support = kernel.support * filterscale
  const size = Math.ceil(support) * 2 + 1
  const kk = new Float64Array(outSize * size)
  const bounds = new Int32Array(outSize * 2)
  const inverse = 1 / filterscale
  for (let xx = 0; xx < outSize; xx++) {
    const center = (xx + 0.5) * scale
    let ww = 0
    let xmin = Math.trunc(center - support + 0.5)
    if (xmin < 0) xmin = 0
    let xmax = Math.trunc(center + support + 0.5)
    if (xmax > inSize) xmax = inSize
    xmax -= xmin
    const at = xx * size
    for (let x = 0; x < xmax; x++) {
      const w = kernel.filter((x + xmin - center + 0.5) * inverse)
      kk[at + x] = w
      ww += w
    }
    if (ww !== 0) for (let x = 0; x < xmax; x++) kk[at + x] = kk[at + x]! / ww
    bounds[xx * 2] = xmin
    bounds[xx * 2 + 1] = xmax
  }
  return { size, bounds, kk }
}

/** normalize_coeffs_8bpc: the weights in fixed point. */
function fixedPoint(kk: Float64Array): Float64Array {
  const out = new Float64Array(kk.length)
  const one = 2 ** PRECISION_BITS
  for (let i = 0; i < kk.length; i++) {
    const k = kk[i]!
    out[i] = k < 0 ? Math.trunc(-0.5 + k * one) : Math.trunc(0.5 + k * one)
  }
  return out
}

const HALF = 2 ** (PRECISION_BITS - 1)
const ONE = 2 ** PRECISION_BITS

function clip8(sum: number): number {
  const value = Math.floor(sum / ONE)
  return value < 0 ? 0 : value > 255 ? 255 : value
}

function horizontal8(image: Bytes, outWidth: number, first: number, rows: number, c: Coefficients): Bytes {
  const { channels, data } = image
  const kk = fixedPoint(c.kk)
  const out = new Uint8Array(outWidth * rows * channels)
  for (let yy = 0; yy < rows; yy++) {
    const line = (yy + first) * image.width * channels
    for (let xx = 0; xx < outWidth; xx++) {
      const xmin = c.bounds[xx * 2]!
      const xmax = c.bounds[xx * 2 + 1]!
      const k = xx * c.size
      for (let b = 0; b < channels; b++) {
        let ss = HALF
        for (let x = 0; x < xmax; x++) ss += data[line + (x + xmin) * channels + b]! * kk[k + x]!
        out[(yy * outWidth + xx) * channels + b] = clip8(ss)
      }
    }
  }
  return { width: outWidth, height: rows, channels, data: out }
}

function vertical8(image: Bytes, outHeight: number, c: Coefficients): Bytes {
  const { width, channels, data } = image
  const kk = fixedPoint(c.kk)
  const out = new Uint8Array(width * outHeight * channels)
  for (let yy = 0; yy < outHeight; yy++) {
    const k = yy * c.size
    const ymin = c.bounds[yy * 2]!
    const ymax = c.bounds[yy * 2 + 1]!
    for (let xx = 0; xx < width; xx++) {
      for (let b = 0; b < channels; b++) {
        let ss = HALF
        for (let y = 0; y < ymax; y++) ss += data[((y + ymin) * width + xx) * channels + b]! * kk[k + y]!
        out[(yy * width + xx) * channels + b] = clip8(ss)
      }
    }
  }
  return { width, height: outHeight, channels, data: out }
}

function horizontalF(image: Floats, outWidth: number, first: number, rows: number, c: Coefficients): Floats {
  const out = new Float32Array(outWidth * rows)
  for (let yy = 0; yy < rows; yy++) {
    const line = (yy + first) * image.width
    for (let xx = 0; xx < outWidth; xx++) {
      const xmin = c.bounds[xx * 2]!
      const xmax = c.bounds[xx * 2 + 1]!
      const k = xx * c.size
      let ss = 0
      for (let x = 0; x < xmax; x++) ss = fma(image.data[line + x + xmin]!, c.kk[k + x]!, ss)
      out[yy * outWidth + xx] = ss
    }
  }
  return { width: outWidth, height: rows, data: out }
}

function verticalF(image: Floats, outHeight: number, c: Coefficients): Floats {
  const { width } = image
  const out = new Float32Array(width * outHeight)
  for (let yy = 0; yy < outHeight; yy++) {
    const k = yy * c.size
    const ymin = c.bounds[yy * 2]!
    const ymax = c.bounds[yy * 2 + 1]!
    for (let xx = 0; xx < width; xx++) {
      let ss = 0
      for (let y = 0; y < ymax; y++) ss = fma(image.data[(y + ymin) * width + xx]!, c.kk[k + y]!, ss)
      out[yy * width + xx] = ss
    }
  }
  return { width, height: outHeight, data: out }
}

interface Passes<T> {
  horizontal: (image: T, outWidth: number, first: number, rows: number, c: Coefficients) => T
  vertical: (image: T, outHeight: number, c: Coefficients) => T
  copy: (image: T) => T
}

/** ImagingResampleInner: which passes, in which order, on which rows. */
function resample<T extends { width: number; height: number }>(image: T, width: number, height: number, filter: Filter, passes: Passes<T>): T {
  const kernel = KERNELS[filter]
  const needHorizontal = width !== image.width
  const needVertical = height !== image.height
  // Pillow runs the vertical pass first when the height shrinks more than twice the width.
  const horizontalFirst = !(image.height - height > 0 && image.height - height > (image.width - width) * 2)
  let vert: Coefficients | null = null
  let horiz: Coefficients | null = null
  let first = 0
  let last = image.height
  if ((needHorizontal && horizontalFirst) || needVertical) vert = coefficients(image.height, height, kernel)
  if (needHorizontal) {
    if (horizontalFirst) {
      first = vert!.bounds[0]!
      last = vert!.bounds[height * 2 - 2]! + vert!.bounds[height * 2 - 1]!
      if (first !== 0) for (let i = 0; i < height; i++) vert!.bounds[i * 2] = vert!.bounds[i * 2]! - first
    }
    horiz = coefficients(image.width, width, kernel)
  }
  let current = image
  let done = false
  if (horizontalFirst) {
    if (needHorizontal) {
      current = passes.horizontal(current, width, first, last - first, horiz!)
      done = true
    }
    if (needVertical) {
      current = passes.vertical(current, height, vert!)
      done = true
    }
  } else {
    if (needVertical) {
      current = passes.vertical(current, height, vert!)
      done = true
    }
    if (needHorizontal) {
      current = passes.horizontal(current, width, 0, current.height, horiz!)
      done = true
    }
  }
  return done ? current : passes.copy(current)
}

const BYTES: Passes<Bytes> = {
  horizontal: horizontal8,
  vertical: vertical8,
  copy: (image) => ({ ...image, data: image.data.slice() }),
}
const FLOATS: Passes<Floats> = {
  horizontal: horizontalF,
  vertical: verticalF,
  copy: (image) => ({ ...image, data: image.data.slice() }),
}

/** rgbA2rgba: the colours times the alpha, rounded as Pillow's MULDIV255. */
function premultiplied(image: Bytes): Bytes {
  const data = image.data.slice()
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    for (let b = 0; b < 3; b++) {
      const tmp = data[i + b]! * alpha + 128
      data[i + b] = ((tmp >> 8) + tmp) >> 8
    }
  }
  return { ...image, data }
}

/** rgba2rgbA: the colours divided back by the alpha, truncated and clipped. */
function unpremultiplied(image: Bytes): Bytes {
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]!
    if (alpha === 255 || alpha === 0) continue
    for (let b = 0; b < 3; b++) {
      const value = Math.trunc((255 * data[i + b]!) / alpha)
      data[i + b] = value > 255 ? 255 : value
    }
  }
  return image
}

/** `Image.resize((width, height), filter)` of an 8-bit image: 1 channel ("L"), 3 ("RGB") or 4
 * ("RGBA", premultiplied around the resampling). The same size gives a copy. */
export function resize(image: Bytes, width: number, height: number, filter: Filter = 'bicubic'): Bytes {
  if (width === image.width && height === image.height) return BYTES.copy(image)
  if (image.channels === 4) return unpremultiplied(resample(premultiplied(image), width, height, filter, BYTES))
  return resample(image, width, height, filter, BYTES)
}

/** `Image.resize((width, height), filter)` of a float image (mode "F"). */
export function resizeFloat(image: Floats, width: number, height: number, filter: Filter): Floats {
  if (width === image.width && height === image.height) return FLOATS.copy(image)
  return resample(image, width, height, filter, FLOATS)
}
