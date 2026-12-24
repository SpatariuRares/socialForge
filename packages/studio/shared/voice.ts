/** Local voice data never enters the post or the profile list. */
export interface ChannelVoice {
  revision: string
  savedAt: string
  seconds: number
  transcript: string
  audio: string // base64 PCM WAV, at most 30 seconds in the encoder's format
}

export interface VoiceClip {
  audio: string // base64 of the upload, never a path
  prepared?: boolean // an exported reference with its transcript, already levelled
  start: number
  end: number
  transcript: string
}

export const MAX_FILES = 5
export const MAX_AUDIO_BYTES = 16 * 1024 * 1024
export const MAX_TEXT = 300
export const MAX_TRANSCRIPT = 1500
