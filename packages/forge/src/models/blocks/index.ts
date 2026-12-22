/** The built-in blocks, by name, in the order of their folders (ReelForge's ENGINE of blocks). */

import type { Block } from './block.ts'
import { BLOCK as cover } from './cover.ts'
import { BLOCK as fact } from './fact.ts'
import { BLOCK as image } from './image.ts'
import { BLOCK as list } from './list.ts'
import { BLOCK as number } from './number.ts'
import { BLOCK as photo } from './photo.ts'
import { BLOCK as point } from './point.ts'
import { BLOCK as question } from './question.ts'
import { BLOCK as scene3d } from './scene3d.ts'
import { BLOCK as who } from './who.ts'

export const ENGINE: ReadonlyMap<string, Block> = new Map([cover, fact, image, list, number, photo, point, question, scene3d, who].map((block) => [block.name, block]))
