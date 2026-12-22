// The golden cases of contracts/assets-read, written by ReelForge v0.16.0: each reader on a small
// project, called from its folder, against what ReelForge's returned or the line it stopped with.
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { brand, config } from '../../src/project/index.ts'
import { afterAll, describe, expect, it } from 'vitest'
import type { Outcome, ReaderCase } from '../../../../contracts/assets-read/golden.ts'
import { AssetsReadError } from '../../src/assets/errors.ts'
import * as presenter from '../../src/assets/presenter.ts'
import * as presenterTrack from '../../src/assets/presenter-track.ts'
import * as voiceover from '../../src/assets/voiceover.ts'

const CASES: ReaderCase[] = JSON.parse(readFileSync(new URL('../../../../contracts/assets-read/golden/cases.json', import.meta.url), 'utf8'))
const top = realpathSync(mkdtempSync(join(tmpdir(), 'assets-read-')))
afterAll(() => rmSync(top, { recursive: true, force: true }))

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value, (_, v: unknown) => (typeof v === 'bigint' ? Number(v) : v)))

function called(found: ReaderCase, root: string): unknown {
  const args = JSON.parse(JSON.stringify(found.args).replaceAll('<ROOT>', root)) as { scenes: number; timings: string; folder: string; role: string; outfit: string; poses: string[] }
  const project = config.load(root)
  const pack = brand.load(project.brand, project.root, () => {})
  switch (found.fn) {
    case 'found': {
      const spoken = voiceover.found(project, pack, 'faro', project.content, args.scenes)
      return spoken && { ...spoken, ends: voiceover.sceneEnds(spoken) }
    }
    case 'word_starts':
      return voiceover.wordStarts(args.timings)
    case 'read':
      return presenterTrack.read(pack, 'faro', args.folder)
    case 'pose':
      return presenter.pose(pack.presenter!, args.role)
    case 'wardrobe':
      return presenter.wardrobe(pack.presenter!, args.outfit, args.poses, root)
  }
}

function outcome(found: ReaderCase): Outcome {
  const root = join(top, found.case.replaceAll(' ', '-'))
  for (const [path, data] of Object.entries(found.files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof data === 'string' ? data : Buffer.from(data.base64, 'base64'))
  }
  for (const [path, seconds] of Object.entries(found.mtimes)) utimesSync(join(root, path), seconds, seconds)
  const cwd = process.cwd()
  process.chdir(root)
  try {
    return JSON.parse(JSON.stringify({ result: plain(called(found, root)) }).replaceAll(root, '<ROOT>'))
  } catch (error) {
    if (error instanceof AssetsReadError) return { stop: error.message.replaceAll(root, '<ROOT>') }
    if (error instanceof Error) return { raised: error.name, text: error.message.replaceAll(root, '<ROOT>') }
    throw error
  } finally {
    process.chdir(cwd)
  }
}

describe('the readers, as ReelForge v0.16.0 read the same files', () => {
  it.each(CASES.map((found) => [found.case, found] as const))('%s', (_, found) => {
    expect(outcome(found)).toEqual(found.expected)
  })
})
