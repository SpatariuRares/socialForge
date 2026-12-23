/** The files the director judges the take against: the draft of the post and the rules of the
 * project. They go to the service of the agent, so only text files of those folders are read. */

import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'

/** Bytes of each group of files: the request must stay quick to read. */
const MOST_BYTES = 60_000

export interface Sources {
  files: { name: string; text: string }[]
  /** The files that did not fit. */
  leftOut: string[]
}

const NONE: Sources = { files: [], leftOut: [] }

/** The real path of a file under `root`; null when there is none or it is a link out of `root`. */
function inside(root: string, name: string): string | null {
  try {
    const path = realpathSync(join(root, name))
    return path.startsWith(realpathSync(root) + sep) && statSync(path).isFile() ? path : null
  } catch {
    return null
  }
}

function markdown(root: string, folder: string): string[] {
  try {
    return readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.md$/i.test(name))
      .map((name) => join(folder, name))
      .sort()
  } catch {
    return []
  }
}

/** Whole files, in order, as long as they fit. */
function read(root: string, names: string[]): Sources {
  const sources: Sources = { files: [], leftOut: [] }
  let room = MOST_BYTES
  for (const name of names) {
    const path = inside(root, name)
    if (!path) continue
    const shown = name.split(sep).join('/')
    const { size } = statSync(path)
    if (size > room) {
      sources.leftOut.push(shown)
      continue
    }
    room -= size
    sources.files.push({ name: shown, text: readFileSync(path, 'utf8').trim() })
  }
  return sources
}

export function draftSources(draft: string | null): Sources {
  return draft ? read(draft, ['copy.json', 'facts.json', ...markdown(draft, 'voices')]) : NONE
}

export function projectSources(project: string | null): Sources {
  if (!project) return NONE
  const main = ['AGENTS.md', 'CLAUDE.md'].find((name) => inside(project, name))
  const size = (name: string) => {
    const path = inside(project, name)
    return path ? statSync(path).size : 0
  }
  // The smallest first, so that one long file does not push out all the others.
  const knowledge = markdown(project, join('brand', 'knowledge')).sort((a, b) => size(a) - size(b))
  return read(project, [...(main ? [main] : []), join('brand', 'voice.md'), ...knowledge])
}
