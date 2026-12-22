/**
 * Foto («photo»): a photo from the facts of the post (`photos`), full page, with the optional
 * caption, on `nero`. Carousel only.
 */

import { copyFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ModelsError } from '../errors.ts'
import { equal, item, isInt, str, sub, type PyDict } from '../py.ts'
import { urlsplit } from '../url.ts'
import { block, standardFill, suffix, type Check, type Fill } from './block.ts'

/** The sample photo of the fragment. */
export const EXAMPLE = 'assets/photo-1.jpg'

export function problems(slide: PyDict, check: Check): string[] {
  const photo = item(slide, 'photo')
  const count = check.photos.length
  // `photo in range(1, count + 1)`: an int (or a bool, or an integral float) from 1 to count.
  const inRange = (isInt(photo) || typeof photo === 'number') && [...Array(count).keys()].some((n) => equal(photo, BigInt(n + 1)))
  if (inRange) return []
  if (count) return [`${check.where}: «photo» is the number of one of the ${count} photos in the facts`]
  return [`${check.where}: the post has no photos in its facts`]
}

/** The photo copied into the project, next to the other parts: a photo without a scheme is a
 * project file, relative to the folder of reelforge.toml, like the one of an example. A URL is
 * downloaded by the engine (`fill.download`). */
export function fill(source: string, slide: PyDict, fill: Fill): string {
  const url = item(item(fill.post, 'photos'), sub(item(slide, 'photo'), 1n))
  const split = urlsplit(url)
  const name = `photo-${str(item(slide, 'photo'))}${suffix(split?.path ?? '')}`
  const target = join(fill.project, 'assets', name)
  if (split?.scheme) {
    if (!fill.download) throw new ModelsError(`${str(url)}: the photo is downloaded by the engine, which gives the fill its download`)
    writeFileSync(target, fill.download(url as string))
  } else {
    copyFileSync(join(fill.scope.config.root, str(url)), target)
  }
  return standardFill(source, slide, fill).replaceAll(EXAMPLE, `assets/${name}`)
}

export const BLOCK = block({ name: 'photo', theme: 'nero', fields: ['photo'], problems, fill })
