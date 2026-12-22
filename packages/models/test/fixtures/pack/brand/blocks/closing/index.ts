// «closing»: the last slide, the «follow us», 2.5 seconds in the reel.
import { block } from '@social-forge/models'

export const BLOCK = block({ name: 'closing', theme: 'tenue', once: true, poses: ['celebrate'], seconds: () => 2.5 })
