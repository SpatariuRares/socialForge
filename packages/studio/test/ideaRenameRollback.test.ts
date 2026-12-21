import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { createStudioServer } from '../server/app'

/** Removing a file fails while `failRemoval` is set: the last step of a rename, after the note was copied and the links rewritten. */
const removal = vi.hoisted(() => ({ fail: false }))
vi.mock('node:fs/promises', async (original) => {
  const actual = await original<typeof import('node:fs/promises')>()
  return {
    ...actual,
    unlink: async (path: Parameters<typeof actual.unlink>[0]) => {
      if (removal.fail) throw Object.assign(new Error('EIO: i/o error, unlink'), { code: 'EIO' })
      return actual.unlink(path)
    },
  }
})

let scratch: string
let server: Server
let url: string

const SEED = 'Modelli/Idea - Seed round.md'
const SEED_NOTE = ['---', 'tipo: idea', 'stato: Idea', '---', '# Seed round', ''].join('\n')
const LINKING = 'Redazione/Selezione.md'
const LINKING_NOTE = 'Vedi [[Idee/Modelli/Idea - Seed round|il seed]].\n'

const vault = (path = '') => join(scratch, 'Vault', ...path.split('/').filter(Boolean))

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-idea-rollback-')))
  await mkdir(vault('Idee/Modelli'), { recursive: true })
  await mkdir(vault('Redazione'), { recursive: true })
  await writeFile(vault(`Idee/${SEED}`), SEED_NOTE)
  await writeFile(vault(LINKING), LINKING_NOTE)
  server = createStudioServer({ staticDir: join(scratch, 'public'), ideaLake: { vault: vault(), ideas: vault('Idee') }, today: () => '2030-01-02' })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  url = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
})

afterEach(async () => {
  removal.fail = false
  if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()))
  await rm(scratch, { recursive: true, force: true })
})

describe('a rename that fails while applying', () => {
  it('undoes what it applied: the note back at its name, the links as they were', async () => {
    const version = (await (await fetch(`${url}/api/ideas/note?path=${encodeURIComponent(SEED)}`)).json()).version
    removal.fail = true

    const response = await fetch(`${url}/api/ideas/stage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path: SEED, version, stage: 'Bozza' }) })

    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ code: 'failed', error: 'The change failed (EIO: i/o error, unlink): nothing was changed.' })
    expect(await readdir(vault('Idee/Modelli'))).toEqual(['Idea - Seed round.md'])
    expect(await readFile(vault(`Idee/${SEED}`), 'utf8')).toBe(SEED_NOTE)
    expect(await readFile(vault(LINKING), 'utf8')).toBe(LINKING_NOTE)
    expect(await readdir(vault('Redazione'))).toEqual(['Selezione.md'])
  })
})
