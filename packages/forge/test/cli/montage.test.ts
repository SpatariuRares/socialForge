// The `montage` commands (ReelForge's tests/test_montage_cli.py): `reelforge montage assemble <id>`
// writes footage.mp4 and voice.wav from cuts.json, `montage silences <id> [--json]` prints the
// speech ranges of each clip of the footage folder and writes nothing. ffmpeg is answered by the
// fake of the media tests.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { COMMANDS } from '../../src/cli/commands.ts'
import { main } from '../../src/cli/cli.ts'
import { FakeRun } from '../media/montage-fake.ts'
import { project } from '../models/montage-post.ts'

let root: string
let post: string
let fake: FakeRun

async function reelforge(...argv: string[]): Promise<{ stdout: string; stderr: string; exit: number }> {
  let stdout = ''
  let stderr = ''
  const io = { stdout: (text: string) => void (stdout += text), stderr: (text: string) => void (stderr += text) }
  const exit = await main(argv, io, { cwd: root, render: { runner: fake.async, clips: fake.clips } })
  return { stdout, stderr, exit }
}

const writeCuts = (cuts: unknown): void => writeFileSync(join(post, 'cuts.json'), JSON.stringify(cuts))

function written(folder: string): string[] {
  if (!existsSync(folder)) return []
  return readdirSync(folder, { recursive: true }).map(String).sort()
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'montage-cli-')))
  project(root)
  const footage = join(root, 'media', 'talk')
  mkdirSync(footage, { recursive: true })
  for (const name of ['take1.mov', 'take2.mp4', 'notes.txt']) writeFileSync(join(footage, name), 'clip')
  post = join(root, 'content', 'drafts', 'talk')
  mkdirSync(post, { recursive: true })
  writeFileSync(join(post, 'copy.json'), JSON.stringify({ format: 'montage', footage: 'media/talk', caption: 'A talk.' }))
  fake = new FakeRun()
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

describe('reelforge montage', () => {
  it('assemble writes the footage and the voice', async () => {
    writeCuts([{ clip: 'take1.mov', in: 0, out: 2.5 }])
    const done = await reelforge('montage', 'assemble', 'talk')
    expect(done.exit, done.stderr).toBe(0)
    const footage = join(root, 'out', 'talk', 'montage', 'footage.mp4')
    const voice = join(post, 'voices', 'voice.wav')
    expect(existsSync(footage)).toBe(true)
    expect(existsSync(voice)).toBe(true)
    expect(done.stdout).toBe(`${footage}\n${voice}\n2.50 s\n`)
  })

  it('assemble stops on the problems of the cuts', async () => {
    writeCuts([{ clip: 'take9.mov', in: 0, out: 1 }])
    const done = await reelforge('montage', 'assemble', 'talk')
    expect(done.exit).toBe(1)
    expect(done.stderr).toContain('talk: cut 1 (take9.mov)')
    expect(fake.encodes()).toEqual([])
  })

  it('assemble without cuts stops with one line', async () => {
    const done = await reelforge('montage', 'assemble', 'talk')
    expect(done.exit).toBe(1)
    expect(done.stderr).toContain('cuts.json is missing')
  })

  it('silences prints each clip and writes nothing', async () => {
    const before = [written(join(root, 'content')), written(join(root, 'out'))]
    const done = await reelforge('montage', 'silences', 'talk')
    expect(done.exit, done.stderr).toBe(0)
    expect(done.stdout).toBe(['take1.mov (10.00 s): 2 ranges', '  0.00-2.10  2.10 s', '  2.93-7.60  4.67 s', 'take2.mp4 (10.00 s): 2 ranges', '  0.00-2.10  2.10 s', '  2.93-7.60  4.67 s', ''].join('\n'))
    expect([written(join(root, 'content')), written(join(root, 'out'))]).toEqual(before)
  })

  it('silences as JSON', async () => {
    const done = await reelforge('montage', 'silences', 'talk', '--json')
    expect(done.exit, done.stderr).toBe(0)
    expect(JSON.parse(done.stdout)).toEqual([
      { clip: 'take1.mov', seconds: 10.0, speech: [[0.0, 2.1], [2.93, 7.6]] },
      { clip: 'take2.mp4', seconds: 10.0, speech: [[0.0, 2.1], [2.93, 7.6]] },
    ])
  })

  it('stops without the footage folder', async () => {
    writeFileSync(join(post, 'copy.json'), JSON.stringify({ format: 'montage' }))
    writeCuts([{ clip: 'take1.mov', in: 0, out: 1 }])
    for (const command of ['assemble', 'silences']) {
      const done = await reelforge('montage', command, 'talk')
      expect(done.exit, command).toBe(1)
      expect(done.stderr, command).toContain('`footage`')
    }
  })

  it('stops without copy.json', async () => {
    const done = await reelforge('montage', 'assemble', 'other')
    expect(done.exit).toBe(1)
    expect(done.stderr).toBe(`other: ${join(root, 'content', 'other', 'copy.json')} is missing\n`)
  })

  it('names the right commands on a wrong one', async () => {
    const done = await reelforge('montage', 'cut', 'talk')
    expect(done.exit).toBe(1)
    expect(done.stderr).toBe('montage assemble <name>, montage silences <name> [--json]\n')
  })

  it('is in the help', async () => {
    const done = await reelforge('--help')
    expect(done.exit).toBe(0)
    expect(done.stdout).toContain('montage assemble <name>')
    expect(done.stdout).toContain('montage silences <name> [--json]')
    expect(Object.keys(COMMANDS)).toContain('montage')
    expect((await reelforge('montage', '--help')).exit).toBe(0)
  })
})
