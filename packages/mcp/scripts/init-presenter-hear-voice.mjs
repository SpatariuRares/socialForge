#!/usr/bin/env node
/**
 * Hear a draft voice before it is declared: the engine's `forge-media-gen voice show` and
 * `voice take`, with the voice file given here instead of the one `[knowledge].speech_voice` of
 * brand.toml declares (ReelForge 0.16's init-presenter/scripts/hear_voice.py, on the TypeScript
 * engine). The `init-presenter` skill declares the voice only once the owner has heard and kept
 * it, so a session stopped before that leaves the voice step missing, never done unheard.
 *
 * The rest of the project (Speech Provider, page language, keys, Transcription Provider) is read as
 * forge-media-gen reads it, from the reelforge.toml found by walking up from the current folder.
 *
 *     node init-presenter-hear-voice.mjs <voice file> show
 *     node init-presenter-hear-voice.mjs <voice file> take <folder> "<text>" [seeds…]
 *
 * `take` calls the Speech Provider: it is paid. The engine must be built (packages/forge/dist).
 */
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const USAGE = 'usage: init-presenter-hear-voice.mjs <voice file> show | take <folder> "<text>" [seeds…]'
const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'forge', 'dist')
const engine = (path) => import(pathToFileURL(join(DIST, path)).href)

const [file, command, ...args] = process.argv.slice(2)
if (!file || !((command === 'show' && args.length === 0) || (command === 'take' && args.length >= 2))) {
  process.stderr.write(USAGE + '\n')
  process.exit(2)
}
if (!existsSync(DIST)) {
  process.stderr.write(`${DIST} is missing: build the engine (npm --prefix packages/forge ci)\n`)
  process.exit(1)
}

const { brand, config, ConfigError } = await engine('project/index.js')
await engine('reel/adapters.js')
const { systemContext } = await engine('images/context.js')
const { MediaGenError } = await engine('images/errors.js')
const settings = await engine('reel/voice/speech-settings.js')
const voice = await engine('reel/voice/voice.js')

try {
  const cwd = process.cwd()
  const project = config.load(cwd)
  const pack = brand.load(project.brand, project.root, (line) => process.stderr.write(line + '\n'))
  const info = settings.project(project, pack)
  const path = resolve(cwd, file)
  const knowledge = new Map(info.get('knowledge') ?? [])
  knowledge.set(settings.KEY, new Map([['path', path], ['exists', existsSync(path)]]))
  info.set('knowledge', knowledge)
  const found = settings.load(info)
  const run = { cwd, context: systemContext() }
  if (command === 'show') voice.show(found, run)
  else await voice.take(found, args[0], args[1], args.slice(2), run)
} catch (error) {
  if (error instanceof MediaGenError || error instanceof ConfigError) {
    process.stderr.write(error.message + '\n')
    process.exit(1)
  }
  throw error
}
