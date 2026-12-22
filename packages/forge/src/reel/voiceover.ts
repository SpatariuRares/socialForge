/**
 * The Voiceover of a post (ReelForge's voiceover.py): voice.wav and timings.json in the voices
 * folder of the post. The reader is in packages/assets-read, so that the packages that only read
 * it need no native module; here it stops with MediaGenError, as the voice commands do.
 */

import { rethrownAs } from '../assets/index.ts'
import * as read from '../assets/voiceover.ts'
import { MediaGenError } from '../images/errors.ts'

export { DEFAULT_NAMES, FOLDER, KEY, sceneEnds, voicesFolder } from '../assets/voiceover.ts'
export type { FileNames, Voiceover } from '../assets/voiceover.ts'

export const fileNames = rethrownAs(MediaGenError, read.fileNames)
export const found = rethrownAs(MediaGenError, read.found)
export const wordStarts = rethrownAs(MediaGenError, read.wordStarts)
export const length = rethrownAs(MediaGenError, read.length)
export const startsOf = rethrownAs(MediaGenError, read.startsOf)
