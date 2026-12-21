import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { needsBuild, supportedNode } from '../scripts/start.mjs'

let root = ''
afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = '' })

const at = (path: string, seconds: number) => utimes(path, seconds, seconds)

describe('the launch command', () => {
  it('builds when the web app is missing or older than one of its sources, and not otherwise', async () => {
    root = await mkdtemp(join(tmpdir(), 'studio-start-'))
    await mkdir(join(root, 'src', 'components'), { recursive: true })
    await writeFile(join(root, 'src', 'components', 'App.vue'), '<template />')
    await at(join(root, 'src', 'components', 'App.vue'), 1_000)
    await at(join(root, 'src', 'components'), 1_000)
    await at(join(root, 'src'), 1_000)
    expect(needsBuild(root)).toBe(true)

    await mkdir(join(root, 'dist'))
    await writeFile(join(root, 'dist', 'index.html'), '<html>')
    await at(join(root, 'dist', 'index.html'), 2_000)
    expect(needsBuild(root)).toBe(false)

    await at(join(root, 'src', 'components', 'App.vue'), 3_000)
    expect(needsBuild(root)).toBe(true)
  })

  it('builds when the queue contract the web app imports changed after the build', async () => {
    root = await mkdtemp(join(tmpdir(), 'studio-start-'))
    const studio = join(root, 'packages', 'studio')
    const contract = join(root, 'contracts', 'queue')
    await mkdir(join(studio, 'dist'), { recursive: true })
    await mkdir(contract, { recursive: true })
    await writeFile(join(contract, 'options.ts'), 'export {}')
    await at(join(contract, 'options.ts'), 1_000)
    await at(contract, 1_000)
    await writeFile(join(studio, 'dist', 'index.html'), '<html>')
    await at(join(studio, 'dist', 'index.html'), 2_000)
    expect(needsBuild(studio)).toBe(false)

    await at(join(contract, 'options.ts'), 3_000)
    expect(needsBuild(studio)).toBe(true)
  })

  it('runs on the Node versions of package.json engines only', () => {
    expect(['22.12.0', '22.20.1', '24.0.0', '25.6.0'].map(supportedNode)).toEqual([true, true, true, true])
    expect(['20.18.0', '22.11.0', '23.5.0'].map(supportedNode)).toEqual([false, false, false])
  })
})
