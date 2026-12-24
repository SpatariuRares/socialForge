import { MAX_AUDIO_BYTES, type ChannelVoice } from '../../shared/voice'
import { readJsonBody, refuseJsonWrite, sendJson, type AreaRoutes } from '../http'
import { VoiceError, type Channel } from './service'

const UPLOAD = Math.ceil(MAX_AUDIO_BYTES * 4 / 3) + 64 * 1024

export function voiceRoutes(channel: Channel): AreaRoutes {
  return async (request, response, url) => {
    const speak = url.pathname === '/api/voice/speak'
    if (!speak && url.pathname !== '/api/voice') return false
    response.setHeader('Cache-Control', 'no-store')
    // Automation needs a revision to pin a take, never the reference audio or transcript.
    const view = (voice: ChannelVoice | null) => voice && url.searchParams.get('view') === 'status'
      ? { revision: voice.revision, seconds: voice.seconds, savedAt: voice.savedAt }
      : voice
    try {
      const method = request.method
      if (!speak && method === 'GET') {
        sendJson(response, 200, { channel: channel.key, voice: view(await channel.read()) })
        return true
      }
      if (method !== 'POST' && (speak || method !== 'DELETE')) return false
      if (refuseJsonWrite(request, response, 'Voice')) return true
      const limit = method === 'POST' && !speak ? UPLOAD : 8192
      if (Number(request.headers['content-length']) > limit) throw new VoiceError(413, 'Request is too large.')
      const body = await readJsonBody(request, limit)
      if (!body) throw new VoiceError(400, 'Invalid voice request.')
      // Even an empty profile may have been reassigned in Settings in another tab.
      if (body.channel !== channel.key) throw new VoiceError(409, 'This channel changed. Reload the page.')
      if (speak) {
        const audio = await channel.speak(body.revision, body.text, body.variation === true, body.seed)
        response.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': audio.length })
        response.end(audio)
      } else if (method === 'DELETE') {
        await channel.remove(body.revision)
        sendJson(response, 200, { voice: null })
      } else {
        const voice = await channel.save(body.revision, body.clips, body.clean === true)
        sendJson(response, 200, { voice: view(voice) })
      }
    } catch (error) {
      if (error instanceof VoiceError) sendJson(response, error.status, { error: error.message })
      else sendJson(response, 500, { error: 'Could not complete the local voice operation.' })
    }
    return true
  }
}
