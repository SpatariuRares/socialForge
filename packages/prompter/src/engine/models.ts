/** The models on this computer: downloaded once, pinned by revision and checksum. */

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, rename, rm, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Problem } from '../problem.ts'

interface ModelFile {
  /** Where the file goes, from the models folder. */
  path: string
  url: string
  size: number
  sha256: string
}

const PARAKEET = 'https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/47ae16ffe8296c615b38407145d645adf5f9e8c0'
const LITERAL = 'https://huggingface.co/XDcobra/wav2vec2-large-xlsr-53-italian-ONNX/resolve/6649e00b79ac5408bd28acf8660a3a903c77be07/onnx'
const VAD = 'https://huggingface.co/csukuangfj/vad/resolve/fba88cd2e921609e7675c3aaf51e0b9b295da4bc'

export const MODEL_FILES = {
  tokens: {
    path: 'parakeet/tokens.txt',
    url: `${PARAKEET}/tokens.txt`,
    size: 93_939,
    sha256: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d',
  },
  decoder: {
    path: 'parakeet/decoder.int8.onnx',
    url: `${PARAKEET}/decoder.int8.onnx`,
    size: 11_845_274,
    sha256: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5',
  },
  joiner: {
    path: 'parakeet/joiner.int8.onnx',
    url: `${PARAKEET}/joiner.int8.onnx`,
    size: 6_355_277,
    sha256: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98',
  },
  encoder: {
    path: 'parakeet/encoder.int8.onnx',
    url: `${PARAKEET}/encoder.int8.onnx`,
    size: 653_312_901,
    sha256: '269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8',
  },
  vocabulary: {
    path: 'literal/vocab.json',
    url: `${LITERAL}/vocab.json`,
    size: 501,
    sha256: 'e2bade4e14caa839f8ab123be7905d2cf16a63153ee23b22a9f33d9b4615691d',
  },
  literal: {
    path: 'literal/model_int8.onnx',
    url: `${LITERAL}/model_int8.onnx`,
    size: 355_019_293,
    sha256: 'a1674f6583c01b638fc91392ae4383b1d5780056cf09dc6425d98243fb1e3d14',
  },
  vad: {
    path: 'silero_vad.onnx',
    url: `${VAD}/silero_vad.onnx`,
    size: 1_807_522,
    sha256: 'a35ebf52fd3ce5f1469b2a36158dba761bc47b973ea3382b3186ca15b1f5af28',
  },
} satisfies Record<string, ModelFile>

type ModelName = keyof typeof MODEL_FILES
export type ModelFiles = Record<ModelName, ModelFile>

/** The absolute path of each file. */
export type ModelPaths = Record<ModelName, string>

/** `done` and `total` are bytes of everything that was missing; `what` is the file on its way. */
export type Progress = (what: string, done: number, total: number) => void

export function modelsFolder(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  if (env.PROMPTER_MODELS) return env.PROMPTER_MODELS
  const caches =
    platform === 'darwin'
      ? join(home, 'Library', 'Caches')
      : platform === 'win32'
        ? (env.LOCALAPPDATA ?? join(home, 'AppData', 'Local'))
        : env.XDG_CACHE_HOME || join(home, '.cache')
  return join(caches, 'social-forge', 'prompter')
}

const sizeOf = (path: string) => stat(path).then((file) => file.size, () => null)

async function checksum(path: string): Promise<string> {
  const hash = createHash('sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest('hex')
}

/** Brings the `.part` file to its full size, from where an earlier run left it. */
async function fetchInto(part: string, { path, url, size }: ModelFile, get: typeof fetch, arrived: (bytes: number) => void): Promise<void> {
  const name = basename(path)
  const { host } = new URL(url)
  const had = (await sizeOf(part)) ?? 0
  if (had === size) return
  const resumed = had > 0 && had < size
  const interrupted = (error: unknown) => {
    const { message, cause } = error as Error
    return new Problem(
      `The download of ${name} stopped (${cause instanceof Error ? cause.message : message}). Start again to go on from there.`,
      'Il download dei modelli si è interrotto. Controlla la connessione e premi di nuovo «Comincia»: riparte da dov’era.',
    )
  }
  const response = await get(url, { headers: resumed ? { range: `bytes=${had}-` } : {} }).catch((error) => {
    throw interrupted(error)
  })
  if (response.status === 429) {
    throw new Problem(`Too many downloads for now: ${host} asks to wait. Try again later.`, `${host} chiede di aspettare prima di scaricare i modelli. Riprova più tardi.`)
  }
  if (!response.ok || !response.body) {
    throw new Problem(`Cannot download ${name}: ${host} answered ${response.status}.`, `Non riesco a scaricare i modelli: ${host} risponde ${response.status}. Riprova più tardi.`)
  }

  const appending = resumed && response.status === 206
  let bytes = appending ? had : 0
  const file = await open(part, appending ? 'a' : 'w')
  try {
    for await (const chunk of response.body) {
      await file.writeFile(chunk)
      bytes += chunk.length
      arrived(bytes)
    }
  } catch (error) {
    throw interrupted(error)
  } finally {
    await file.close()
  }
}

async function download(target: string, file: ModelFile, get: typeof fetch, arrived: (bytes: number) => void): Promise<void> {
  const part = `${target}.part`
  await mkdir(dirname(target), { recursive: true })
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await fetchInto(part, file, get, arrived)
    if ((await checksum(part)) === file.sha256) return rename(part, target)
    await rm(part)
  }
  throw new Problem(
    `${basename(file.path)} arrived twice with a wrong checksum. Try again later.`,
    'Un modello è arrivato rovinato per due volte. Riprova più tardi.',
  )
}

/**
 * Downloads what is missing and returns where everything is. A file gets its final name only after
 * its checksum, so later runs look at the size alone: hashing a gigabyte would delay every start.
 */
export async function ensureModels(
  folder: string,
  progress: Progress,
  { files = MODEL_FILES, fetch: get = fetch }: { files?: ModelFiles; fetch?: typeof fetch } = {},
): Promise<ModelPaths> {
  const all = Object.entries(files).map(([name, file]) => ({ name, file, target: join(folder, file.path) }))
  const sizes = await Promise.all(all.map(({ target }) => sizeOf(target)))
  const missing = all.filter(({ file }, index) => sizes[index] !== file.size)
  const total = missing.reduce((sum, { file }) => sum + file.size, 0)
  let done = 0
  let told = 0
  for (const { file, target } of missing) {
    await download(target, file, get, (bytes) => {
      if (done + bytes - told < total / 200) return
      told = done + bytes
      progress(basename(file.path), told, total)
    })
    done += file.size
    progress(basename(file.path), done, total)
  }
  return Object.fromEntries(all.map(({ name, target }) => [name, target])) as ModelPaths
}
