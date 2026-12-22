/**
 * The folders of the posts (ReelForge's paths.py): the project's folders come from
 * reelforge.toml (config.ts); each post sits in the folder of its state, the trial posts of
 * examples/ directly in their folder.
 */

import { readdirSync } from 'node:fs'
import { states, type Config } from './config.ts'
import { comparePaths, isDir, isFile, join, parent } from './pypath.ts'

/** The slug of a name: lower case, every run of other characters a «-», none at the ends. */
export function slug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** The folder of the post `cf` (an identifier or a slug), inside the folder of its state;
 * without one, the folder directly in `content` (the project's, without). */
export function postFolder(config: Config, cf: string, content: string = config.content): string {
  for (const state of states(config)) {
    const folder = join(content, state, cf)
    if (isDir(folder)) return folder
  }
  return join(content, cf)
}

/** The folders of all the posts (those with copy.json), of every state, in `content` (the
 * project's, without), sorted. */
export function postFolders(config: Config, content: string = config.content): string[] {
  const found: string[] = []
  const inside = (folder: string): void => {
    let names: string[]
    try {
      names = readdirSync(folder)
    } catch {
      return
    }
    for (const name of names) {
      const copy = join(folder, name, 'copy.json')
      if (isFile(copy)) found.push(parent(copy))
    }
  }
  inside(content)
  for (const state of states(config)) inside(join(content, state))
  return found.sort(comparePaths)
}
