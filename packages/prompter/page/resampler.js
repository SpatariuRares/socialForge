// @ts-check
/** Half the length of the filter, in periods of the slower of the two rates. */
const REACH = 24

/**
 * Mono samples from one rate to another, block by block. A windowed sinc
 * keeps what lies above half the new rate from folding back over the voice.
 * Returns a function: a block in, the samples it completes out.
 *
 * @param {number} from @param {number} to
 * @returns {(block: Float32Array) => number[]}
 */
export function createResampler(from, to) {
  const divisor = gcd(from, to)
  const phases = to / divisor
  const advance = from / divisor
  const scale = Math.max(1, from / to)
  const half = Math.ceil(REACH * scale)
  const length = half * 2
  const kernels = Array.from({ length: phases }, (_, phase) => kernel(phase / phases, half, 0.9 / scale))

  // The next output lies `phase / phases` after the middle of `held`.
  let held = new Float32Array(length - half)
  let phase = 0

  return (block) => {
    const input = new Float32Array(held.length + block.length)
    input.set(held)
    input.set(block, held.length)
    /** @type {number[]} */
    const output = []
    let start = 0
    while (start + length <= input.length) {
      const weights = /** @type {Float32Array} */ (kernels[phase])
      let sum = 0
      for (let tap = 0; tap < length; tap++) sum += /** @type {number} */ (input[start + tap]) * /** @type {number} */ (weights[tap])
      output.push(sum)
      phase += advance
      start += Math.floor(phase / phases)
      phase %= phases
    }
    held = input.slice(start)
    return output
  }
}

/** `cutoff` is a fraction of half the input rate. Blackman window, unit gain. @param {number} offset @param {number} half @param {number} cutoff */
function kernel(offset, half, cutoff) {
  const weights = new Float32Array(half * 2)
  let total = 0
  for (let tap = 0; tap < weights.length; tap++) {
    const x = tap - (half - 1) - offset
    const sinc = x === 0 ? 1 : Math.sin(Math.PI * cutoff * x) / (Math.PI * cutoff * x)
    const turn = (Math.PI * x) / half
    const weight = sinc * (0.42 + 0.5 * Math.cos(turn) + 0.08 * Math.cos(2 * turn))
    weights[tap] = weight
    total += weight
  }
  return weights.map((weight) => weight / total)
}

/** @param {number} a @param {number} b @returns {number} */
function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b)
}
