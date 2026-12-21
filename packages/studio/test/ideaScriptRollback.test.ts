import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'

/** Writing over the idea note fails while `fail` is set: the step after its script note was created. */
const replacing = vi.hoisted(() => ({ fail: false }))
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>()
  return {
    ...actual,
    rename: async (from: Parameters<typeof actual.rename>[0], to: Parameters<typeof actual.rename>[1]) => {
      if (replacing.fail) throw Object.assign(new Error('EIO: i/o error, rename'), { code: 'EIO' })
      return actual.rename(from, to)
    },
  }
})

let scratch: string
let server: Server
let url: string

const SEED = 'Modelli/Bozza - Seed round.md'
const SEED_NOTE = ['---', 'tipo: idea', 'stato: Bozza', '---', '# Seed round', ''].join('\n')
const TEMPLATE = ['---', 'tipo: template', '---', '', '# {{title}}', ''].join('\n')

const vault = (path = '') => join(scratch, 'Vault', ...path.split('/').filter(Boolean))

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-script-rollback-')))
  await mkdir(vault('Idee/Modelli'), { recursive: true })
  await mkdir(vault('Reel/Copioni'), { recursive: true })
  await writeFile(vault(`Idee/${SEED}`), SEED_NOTE)
  await writeFile(vault('Template reel.md'), TEMPLATE)
  server = createStudioServer({
    staticDir: join(scratch, 'public'),
    ideaLake: { vault: vault(), ideas: vault('Idee'), reelScripts: vault('Reel/Copioni'), reelTemplate: vault('Template reel.md') },
    today: () => '2030-01-02',
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})

afterEach(async () => {
  replacing.fail = false
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('a move to Script that fails while applying', () => {
  it('removes the script note it created and leaves the idea as it was', async () => {
    const version = (await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(SEED)}`)).json()).version
    replacing.fail = true

    const response = await fetch(`${url}/api/ideas/stage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path: SEED, version, stage: 'Copione', answers: { format: 'Reel' } }),
    })

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ code: 'failed', error: 'The change failed (EIO: i/o error, rename): nothing was changed.' })
    expect(await readdir(vault('Reel/Copioni'))).toEqual([])
    expect(await readFile(vault(`Idee/${SEED}`), 'utf8')).toBe(SEED_NOTE)
    expect(await readdir(vault('Idee/Modelli'))).toEqual(['Bozza - Seed round.md'])
  })
})
