/**
 * The formats of one post (ReelForge's post_formats.py, whose rule lives in packages/models): its
 * own `formats` of copy.json, checked, or those of the page; for the commands, a wrong field
 * stops with `<cf>: <reason>`.
 */

import { postFormats, type Py } from '@social-forge/models'
import { paths, pyjson, pypath, type Config } from '@social-forge/project'
import { ContentError } from './errors.ts'

export const FormatsError = postFormats.FormatsError
export type FormatsError = InstanceType<typeof postFormats.FormatsError>

/** The formats of the post with copy.json (or its composed post) `copy`. */
export function of(copy: Py, config: Config): string[] {
  return postFormats.of(copy, config.formats)
}

/** The formats of the post whose copy.json is in `folder`. */
export function ofFolder(folder: string, config: Config): string[] {
  return of(pyjson.loads(pypath.readText(pypath.join(folder, 'copy.json'))), config)
}

/** The formats of post `cf` in `content`; a wrong field stops with `<cf>: <reason>`. */
export function required(cf: string, content: string, config: Config): string[] {
  try {
    return ofFolder(paths.postFolder(config, cf, content), config)
  } catch (error) {
    if (error instanceof FormatsError) throw new ContentError(`${cf}: ${error.message}`)
    throw error
  }
}
