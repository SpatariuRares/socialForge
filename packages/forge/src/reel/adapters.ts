/**
 * The default adapters, joined to the registry when the package loads: the Image Providers codex,
 * openai-compatible and agy, the Speech Providers elevenlabs and openai-compatible, the
 * Transcription Provider openai-compatible: the names packages/project knows, in its order.
 */

import { IMAGE_ADAPTERS } from '../images/image-providers.ts'
import { defaults } from '../images/registry.ts'
import { SPEECH_ADAPTERS, TRANSCRIPTION_ADAPTERS } from './voice/speech-providers.ts'

defaults([...IMAGE_ADAPTERS, ...SPEECH_ADAPTERS, ...TRANSCRIPTION_ADAPTERS])
