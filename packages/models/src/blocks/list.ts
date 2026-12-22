/** Lista («list»): a title and 3 to 5 rows, each with its emoji, in the card. Carousel only. */

import { item, iter, len, pair, split, text } from '../py.ts'
import { block, type Check } from './block.ts'
import type { PyDict } from '../py.ts'

export const ROWS = [3, 5] as const
export const ROW_WORDS = 8

export function problems(slide: PyDict, check: Check): string[] {
  const rows = item(slide, 'items')
  const found: string[] = []
  const count = len(rows)
  if (!(ROWS[0] <= count && count <= ROWS[1])) found.push(`${check.where}: ${count} rows, it needs ${ROWS[0]} to ${ROWS[1]}`)
  for (const entry of iter(rows)) {
    if (split(text(pair(entry)[1], 'split')).length > ROW_WORDS) {
      found.push(`${check.where}: a row over ${ROW_WORDS} words`)
      break
    }
  }
  return found
}

export const BLOCK = block({ name: 'list', themes: ['chiaro', 'tenue', 'lime', 'nero'], fields: ['title', 'items'], problems })
