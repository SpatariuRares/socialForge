import type { ChannelVoice, VoiceClip } from '../../shared/voice'

/** One client for the lifetime of the selected profile, including when there is only one. */
export function voiceClient(profile: string, signal: AbortSignal) {
  const url = '/api/p/' + encodeURIComponent(profile) + '/voice'
  let channel: string
  async function request(method: 'GET' | 'DELETE' | 'POST', payload?: object, path = '') {
    const response = await fetch(url + path, {
      method, signal, cache: 'no-store',
      ...(payload && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel, ...payload }) }),
    })
    if (!response.ok) {
      const problem = await response.json().catch(() => undefined)
      throw new Error(problem?.error || 'Could not reach Voice on this machine.')
    }
    return response
  }
  return {
    async read(): Promise<ChannelVoice | null> {
      const result = await (await request('GET')).json()
      channel = result.channel
      return result.voice
    },
    async save(revision: string | null, clips: VoiceClip[], clean: boolean): Promise<ChannelVoice> {
      return (await (await request('POST', { revision, clips, clean })).json()).voice
    },
    async remove(revision: string) {
      await request('DELETE', { revision })
    },
    async speak(revision: string, text: string, variation: boolean) {
      return (await request('POST', { revision, text, variation }, '/speak')).blob()
    },
  }
}
