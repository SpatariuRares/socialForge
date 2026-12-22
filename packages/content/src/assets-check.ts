/**
 * The assets of the carousel slides, checked before a render (ReelForge's assets_check.py): those
 * the brand pack requires of its template (`[[assets.required]]` of brand.toml, by block kind) and
 * those a post declares slide by slide in `assets.json` beside its copy.json. Only that each file
 * is there and not empty, naming the slide and the file.
 *
 *     {"slides": {"2": ["logos/openai.com.png"], "3": ["logos/alter.png"]}}
 *
 * The numbers are those of the slides of the carousel (1 is the cover); the files are relative to
 * the post folder and stay inside it.
 */

import { statSync } from 'node:fs'
import { modelOf, type PyDict, type Scope } from '@social-forge/models'
import { paths, py, pyjson, pypath } from '@social-forge/project'
import { ContentError } from './errors.ts'

export const FILE = 'assets.json'

const size = (file: string): number => statSync(file).size

/** The required assets of the brand pack missing for the carousel slides of `kinds`. */
export function brandProblems(kinds: readonly string[], scope: Scope): string[] {
  const problems: string[] = []
  for (const asset of scope.brand.required_assets) {
    const slides = kinds.flatMap((kind, n) => (!asset.blocks.length || asset.blocks.includes(kind) ? [n + 1] : []))
    if (!slides.length || (pypath.isFile(asset.file) && size(asset.file))) continue
    const state = pypath.isFile(asset.file) ? 'empty' : 'missing'
    const shown = slides.map((n) => kinds[n - 1]).join(', ')
    const [label, verb] = slides.length === 1 ? ['slide', 'needs'] : ['slides', 'need']
    problems.push(`${label} ${slides.join(', ')} (${shown}) ${verb} ${asset.file}, which is ${state} (required by the brand pack)`)
  }
  return problems
}

/** What is wrong in `assets.json` of the post in `folder`, for a carousel of `count` slides. */
export function postProblems(folder: string, count: number): string[] {
  const file = pypath.join(folder, FILE)
  if (!pypath.isFile(file)) return []
  let data: py.Py
  try {
    data = pyjson.loads(pypath.readText(file))
  } catch (error) {
    if (error instanceof pyjson.JSONDecodeError) return [`${FILE}: ${error.message}`]
    if (py.isOsError(error)) return [`${FILE}: ${py.oserror(error, file)}`]
    throw error
  }
  const slides = py.isDict(data) ? data.get('slides') : undefined
  if (!py.isDict(slides)) return [`${FILE}: slides is a table of slide numbers, each with its list of files`]
  const problems: string[] = []
  const root = pypath.resolve(folder, process.cwd())
  for (const [key, files] of slides) {
    // str.isdigit(), on the ASCII digits the slide numbers are written in.
    if (!/^[0-9]+$/.test(key) || !(1 <= Number(key) && Number(key) <= count)) {
      problems.push(`${FILE}: slide ${key} is not a slide of the post (1–${count})`)
      continue
    }
    if (!py.isList(files) || !files.every((name) => typeof name === 'string' && name !== '')) {
      problems.push(`${FILE}: slides.${key} is a list of files`)
      continue
    }
    for (const name of files as string[]) {
      const path = pypath.resolve(pypath.join(folder, name), process.cwd())
      if (!pypath.isRelativeTo(path, root)) problems.push(`slide ${key}: ${name} is outside the post folder`)
      else if (!pypath.isFile(path)) problems.push(`slide ${key} needs ${name}, which is missing in ${folder}`)
      else if (!size(path)) problems.push(`slide ${key} needs ${name}, which is empty in ${folder}`)
    }
  }
  return problems
}

/** The asset problems of the carousel of post `cf`, composed as `post`, in `content`. */
export function problems(cf: string, post: PyDict, content: string, scope: Scope): string[] {
  const kinds = modelOf(post, scope).carousel(post, scope).map((slide) => py.str(slide.get('kind')))
  return [...brandProblems(kinds, scope), ...postProblems(paths.postFolder(scope.config, cf, content), kinds.length)]
}

/** Stops with `<cf>: <problem>` lines if an asset of the carousel is missing. */
export function required(cf: string, post: PyDict, content: string, scope: Scope): void {
  const found = problems(cf, post, content, scope)
  if (found.length) throw new ContentError(`${cf}: ` + found.join(`\n${cf}: `))
}
