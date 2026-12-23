// @ts-check
/** @typedef {{ deviceId: string, close(): Promise<void> }} Microphone */

/**
 * Opens a microphone as it is: no echo cancelling, noise removal or automatic
 * gain, which would hide the very sounds the prompter looks for.
 * `heard` gets about 100 ms at a time, 16 kHz mono 16-bit; `lost` is called
 * when the microphone is unplugged or taken away.
 *
 * @param {string} deviceId empty for the one the system uses
 * @param {{ heard(samples: Int16Array<ArrayBuffer>): void, lost(): void }} events
 * @returns {Promise<Microphone>}
 */
export async function openMicrophone(deviceId, { heard, lost }) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      ...(deviceId && { deviceId: { exact: deviceId } }),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 1,
    },
  })
  const context = new AudioContext()
  const source = context.createMediaStreamSource(stream)
  const track = /** @type {MediaStreamTrack} */ (stream.getAudioTracks()[0])
  let open = true

  async function close() {
    open = false
    source.disconnect()
    track.stop()
    if (context.state !== 'closed') await context.close()
  }

  try {
    await context.audioWorklet.addModule('worklet.js')
    const worklet = new AudioWorkletNode(context, 'microphone', { numberOfOutputs: 0 })
    worklet.port.onmessage = ({ data }) => {
      if (open) heard(data)
    }
    source.connect(worklet)
    track.addEventListener('ended', () => {
      if (open) lost()
    })
    // Without a click the browser may hold the audio back until one comes.
    if (context.state === 'suspended') addEventListener('pointerdown', () => open && context.resume(), { once: true })
  } catch (error) {
    await close()
    throw error
  }
  return { deviceId: track.getSettings().deviceId ?? '', close }
}

/** The microphones by name. Browsers hide the names until the microphone has been allowed. */
export async function listMicrophones() {
  const devices = await navigator.mediaDevices.enumerateDevices()
  return devices.filter(({ kind, label }) => kind === 'audioinput' && label)
}

/** The loudest sample of a piece, 0 to 1. @param {Int16Array} samples */
export function peakOf(samples) {
  let peak = 0
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample))
  return peak / 32_768
}
