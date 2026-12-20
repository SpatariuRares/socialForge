import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readlink, rename, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { isInside } from '../server/fs'
import { readRenderLink, replaceRenderLink, type LinkOperations } from '../server/publishing/planning/renderLink'
import { needsSymlinks } from './symlinks'

let root = ''
const setup = async () => {
  root = await mkdtemp(join(tmpdir(), 'studio-render-link-'))
  for (const dir of ['drafts/orbit', 'approved/2026-12-24-orbit', 'outside/orbit', 'renders']) await mkdir(join(root, dir), { recursive: true })
  return { drafts: join(root, 'drafts'), approved: join(root, 'approved'), renders: join(root, 'renders') }
}

afterEach(async () => { if (root) await rm(root, { recursive: true, force: true }); root = '' })

describe('readRenderLink', () => {
  beforeEach((context) => needsSymlinks(context))

  it('follows a relative link, and an absolute link (a Windows junction) only inside the trusted folders', async () => {
    const { drafts, renders } = await setup()
    await symlink(join('..', 'drafts', 'orbit'), join(renders, 'relative'), 'dir')
    await symlink(join(drafts, 'orbit'), join(renders, 'absolute'), 'dir')
    await symlink(join(root, 'outside', 'orbit'), join(renders, 'escape'), 'dir')
    await mkdir(join(renders, 'folder'))

    expect(await readRenderLink(join(renders, 'relative'), [drafts])).toBe(join(drafts, 'orbit'))
    expect(await readRenderLink(join(renders, 'absolute'), [drafts])).toBe(join(drafts, 'orbit'))
    expect(await readRenderLink(join(renders, 'escape'), [drafts])).toBeUndefined()
    expect(await readRenderLink(join(renders, 'folder'), [drafts])).toBeUndefined()
    expect(await readRenderLink(join(renders, 'missing'), [drafts])).toBeUndefined()
  })
})

describe('replaceRenderLink', () => {
  beforeEach((context) => needsSymlinks(context))

  it('writes a relative link where the system allows one', async () => {
    const { approved, renders } = await setup()
    await symlink(join('..', 'drafts', 'orbit'), join(renders, 'orbit'), 'dir')
    await replaceRenderLink(join(renders, 'orbit'), join(approved, '2026-12-24-orbit'), new Set())
    expect(await readlink(join(renders, 'orbit'))).toBe(join('..', 'approved', '2026-12-24-orbit'))
  })

  it('writes a junction when the system refuses a symbolic link, and sets the old link aside when a rename cannot replace it (Windows)', async () => {
    const { approved, renders } = await setup()
    await symlink(join('..', 'drafts', 'orbit'), join(renders, 'orbit'), 'dir')
    const types: (string | null | undefined)[] = []
    const windowsLike: LinkOperations = {
      symlink: (async (target: string, path: string, type?: string | null) => {
        types.push(type)
        if (type !== 'junction') throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' })
        return symlink(target, path, 'dir')
      }) as LinkOperations['symlink'],
      rename: (async (from: string, to: string) => {
        if (to === join(renders, 'orbit')) {
          const taken = await readlink(to).then(() => true, () => false)
          if (taken) throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' })
        }
        return rename(from, to)
      }) as LinkOperations['rename'],
    }
    const temporary = new Set<string>()
    await replaceRenderLink(join(renders, 'orbit'), join(approved, '2026-12-24-orbit'), temporary, windowsLike)

    expect(types).toEqual(['dir', 'junction'])
    expect(await readlink(join(renders, 'orbit'))).toBe(join(approved, '2026-12-24-orbit'))
    expect(await readRenderLink(join(renders, 'orbit'), [approved])).toBe(join(approved, '2026-12-24-orbit'))
    expect(temporary.size).toBe(0)
  })
})

describe('isInside', () => {
  it('holds for a path under a root, a drive root included, on Windows paths', () => {
    expect(isInside('C:\\page\\content', 'C:\\page\\content\\approved\\orbit', win32)).toBe(true)
    expect(isInside('C:\\', 'C:\\page\\content', win32)).toBe(true)
    expect(isInside('C:\\page\\content', 'C:\\page\\content', win32)).toBe(false)
    expect(isInside('C:\\page\\content', 'C:\\page\\contents\\orbit', win32)).toBe(false)
    expect(isInside('C:\\page\\content', 'D:\\page\\content\\orbit', win32)).toBe(false)
    expect(isInside('C:\\page\\content', 'C:\\page\\other', win32)).toBe(false)
  })

  it('holds for a path under a root on POSIX paths, / included', () => {
    expect(isInside('/', '/page/content', posix)).toBe(true)
    expect(isInside('/page/content', '/page/content-old/orbit', posix)).toBe(false)
  })
})
