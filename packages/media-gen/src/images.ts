/**
 * The images of the page (the presenter sheets, the illustrations of the explainers, the memes)
 * generated with the project's Image Provider, `providers.images` of reelforge.toml, through its
 * adapter in the registry (registry.ts, image-providers.ts), as ReelForge's images.py does.
 * `providers.images` may declare several, in order of preference: the first draws, another
 * declared one only when a command chooses it for its run, and none falls through to another.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { config as projectConfig, pypath, type Brand, type Config } from '@social-forge/project'
import type { Context } from './context.ts'
import { MediaGenError } from './errors.ts'
import { IMAGE_PROVIDERS } from './registry.ts'

/** The kinds of image, by their command-line name, and the drafts folder of each one inside the
 * brand pack; the old command-line names (the folder names) still work as aliases. */
export const SHEETS = 'fogli'
export const MEMES = 'meme'
export const ILLUSTRATIONS = 'illustrazioni'
export const FOLDERS: Record<string, string> = { sheets: SHEETS, memes: MEMES, illustrations: ILLUSTRATIONS }
export const KINDS = [...Object.keys(FOLDERS), ...Object.values(FOLDERS)]
/** The drafts folder of the images, in the presenter folder or in the brand pack. */
export const DRAFTS = 'bozze'
/** The character sheet of an outfit, whose drawing style the illustrations copy. */
export const SHEET = 'foglio.webp'
/** The file name in the folder of its kind, checked before spending the quota. */
export const NAME = /^[a-z0-9][a-z0-9-]*$/
/** The style of the illustrations: the line of the presenter (her sheet is attached only for
 * that), no people, no lettering or brands, and the white background of the card that holds them. */
export const ILLUSTRATION_STYLE =
  'The attached image is ONLY a reference for the drawing style: modern flat 2D illustration, ' +
  'bold clean black outlines, simple cel shading with at most one shadow tone, crisp vector ' +
  'look. Do NOT draw the character from the reference, and draw no people at all. No text, no ' +
  'letters, no numbers, no logos, no brand marks. Square image, one centered illustration with ' +
  'generous empty margin around it, on a plain pure white background. Do not use lime or ' +
  'yellow-green. It is a reusable stock asset: draw the general idea, with no detail tied to ' +
  'one specific date, event or post.\n\nSUBJECT: '

/** The drafts folder of a kind of image, by its English or its older name. */
export function folderOf(kind: string): string {
  return FOLDERS[kind] ?? kind
}

/** Where the images go: only drafts, one folder per kind, in the presenter folder of the brand
 * pack or, without, in the brand pack. */
export function drafts(pack: Brand): string {
  return pypath.join(pack.presenter ? pack.presenter.folder : pack.folder, DRAFTS)
}

/** One drawing: the project, its brand pack, where the command runs and its context. */
export interface Drawing {
  config: Config
  pack: Brand
  cwd: string
  context: Context
}

/** An image from the `prompt` with the reference images, in `out/<name>.png`, drawn by the
 * project's Image Provider: `provider` if given, one declared in providers.images, else the first
 * declared. Stops with one line, writing nothing, if the provider is not declared or cannot draw
 * it: never another provider in its place. */
export async function generate(prompt: string, references: string[], name: string, out: string, drawing: Drawing, provider: string | null = null): Promise<string> {
  if (!NAME.test(name)) throw new MediaGenError(`«${name}»: the name is lowercase, with digits and dashes (scissors, eu-inc-1)`)
  const project = drawing.config
  const chosen = provider ?? project.providers.get('images')!
  if (!project.image_providers.includes(chosen)) {
    throw new MediaGenError(
      `«${chosen}» is not an Image Provider of this project: providers.images of ${projectConfig.FILE} declares ${project.image_providers.join(', ')}`,
    )
  }
  const adapter = IMAGE_PROVIDERS.get(chosen)
  if (!adapter) throw new MediaGenError(`«${chosen}» has no adapter here: register it (registry.ts)`)
  const settings = project.image_settings_of.get(chosen) ?? null
  const image = await adapter.draw({ prompt, references, name, settings, root: project.root, cwd: drawing.cwd }, drawing.context)
  mkdirSync(resolve(drawing.cwd, out), { recursive: true })
  const target = pypath.join(out, `${name}.png`)
  writeFileSync(resolve(drawing.cwd, target), image)
  return target
}

/** The illustration of a slide of the explainer, in the style of the presenter (her sheet),
 * among the illustration drafts without `out`. The background comes out almost white (#FDFDFD):
 * brought to the white of the card by ImageMagick, its frame does not show. */
export async function illustration(name: string, subject: string, drawing: Drawing, out: string | null = null, provider: string | null = null): Promise<string> {
  const presenter = drawing.pack.presenter
  if (presenter === null) {
    throw new MediaGenError('the illustrations take their style from the presenter sheet: the brand pack has no presenter')
  }
  const style = [pypath.join(presenter.folder, presenter.base_outfit, SHEET)]
  const target = out ?? pypath.join(drafts(drawing.pack), ILLUSTRATIONS)
  const image = await generate(ILLUSTRATION_STYLE + subject, style, name, target, drawing, provider)
  const failed = (): MediaGenError => new MediaGenError(`${image}: generated, but the background stays almost white (ImageMagick 7?)`)
  let code: number | null
  try {
    code = await drawing.context.exec(['magick', image, '-fuzz', '2%', '-fill', 'white', '-opaque', 'white', image], drawing.cwd, drawing.context.env)
  } catch {
    throw failed()
  }
  if (code !== 0) throw failed()
  return image
}
