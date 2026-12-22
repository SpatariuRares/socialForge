/** Numero («number»): a research figure, huge, with what it counts and its source. Carousel only. */

import { item, len, type PyDict } from '../py.ts'
import { block, standardFill, type Check, type Fill } from './block.ts'

/** The figure fits on one line: at most 6 characters. */
export const FIGURE_CHARS = 6

/** The longer the figure, the smaller it is, always on one line. */
export function figureSize(slide: PyDict): number {
  return ({ 1: 460, 2: 460, 3: 420, 4: 340 } as Record<number, number>)[len(item(slide, 'value'))] ?? 270
}

export function problems(slide: PyDict, check: Check): string[] {
  if (len(item(slide, 'value')) > FIGURE_CHARS) return [`${check.where}: «value» over ${FIGURE_CHARS} characters`]
  return []
}

export function fill(source: string, slide: PyDict, fill: Fill): string {
  const written = standardFill(source, slide, fill)
  return written.replaceAll('--figure-size: 420px', `--figure-size: ${figureSize(slide)}px`)
}

export const BLOCK = block({ name: 'number', themes: ['nero', 'lime', 'tenue', 'chiaro'], fields: ['value', 'label', 'source'], problems, fill })
