/** Fatto («fact»): a research fact in large type, like a quote, with its source. Carousel only. */

import { block } from './block.ts'

export const BLOCK = block({ name: 'fact', themes: ['tenue', 'chiaro', 'lime', 'nero'], fields: ['text', 'source'] })
