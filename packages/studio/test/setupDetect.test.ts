import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, win32 } from 'node:path'
import { appDataDir } from '../server/setup/appData'
import { detectProject } from '../server/setup/detect'
import { listFolders } from '../server/setup/folders'

let scratch: string

/** A folder shaped like a ReelForge project (`~/dev/spAttI`), with `missing` left out. */
async function reelforgeProject(root: string, missing: string[] = []): Promise<string> {
  const folders = [
    'content/drafts', 'content/approved', 'content/published', '.reelforge-renders',
    'out/reel/programmati', 'out/reel/bozze', 'out/reel/pubblicati',
    'out/caroselli/programmati', 'out/caroselli/bozze', 'out/caroselli/pubblicati',
  ]
  for (const folder of folders) {
    if (!missing.some((gone) => folder === gone || folder.startsWith(`${gone}/`))) await mkdir(join(root, folder), { recursive: true })
  }
  await writeFile(join(root, 'reelforge.toml'), '')
  return root
}

beforeEach(async () => {
  scratch = await realpath(await mkdtemp(join(tmpdir(), 'studio-setup-')))
})
afterEach(async () => {
  await rm(scratch, { recursive: true, force: true })
})

describe('the app data folder', () => {
  it('is the OS app data folder, or STUDIO_APP_DATA when set', () => {
    expect(appDataDir({}, 'darwin', '/Users/me')).toBe('/Users/me/Library/Application Support/Social Forge Studio')
    expect(appDataDir({ APPDATA: 'C:\\Users\\me\\AppData\\Roaming' }, 'win32', 'C:\\Users\\me')).toBe(
      win32.join('C:\\Users\\me\\AppData\\Roaming', 'Social Forge Studio'),
    )
    expect(appDataDir({}, 'linux', '/home/me')).toBe('/home/me/.config/social-forge-studio')
    expect(appDataDir({ XDG_CONFIG_HOME: '/home/me/conf' }, 'linux', '/home/me')).toBe('/home/me/conf/social-forge-studio')
    expect(appDataDir({ STUDIO_APP_DATA: '/tmp/studio-data' }, 'darwin', '/Users/me')).toBe(resolve('/tmp/studio-data'))
  })
})

describe('detecting the folders of a ReelForge project', () => {
  it('finds content, renders, and the scheduled, draft and published folders of both formats', async () => {
    const page = await reelforgeProject(join(scratch, 'spAttI'))

    const found = await detectProject(page)

    expect(found.project).toBe(page)
    expect(found.folders).toEqual({
      content: join(page, 'content'),
      renders: join(page, '.reelforge-renders'),
      reelScheduled: join(page, 'out/reel/programmati'),
      carouselScheduled: join(page, 'out/caroselli/programmati'),
      reelDrafts: join(page, 'out/reel/bozze'),
      carouselDrafts: join(page, 'out/caroselli/bozze'),
      reelPublished: join(page, 'out/reel/pubblicati'),
      carouselPublished: join(page, 'out/caroselli/pubblicati'),
    })
  })

  it('leaves out a folder the project does not have', async () => {
    const page = await reelforgeProject(join(scratch, 'page'), ['out/reel', '.reelforge-renders'])

    const found = await detectProject(page)

    expect(found.folders.content).toBe(join(page, 'content'))
    expect(found.folders.carouselScheduled).toBe(join(page, 'out/caroselli/programmati'))
    expect(found.folders).not.toHaveProperty('renders')
    expect(found.folders).not.toHaveProperty('reelScheduled')
    expect(found.folders).not.toHaveProperty('reelDrafts')
  })

  it('refuses a folder that does not exist', async () => {
    await expect(detectProject(join(scratch, 'nowhere'))).rejects.toThrow('Folder not found')
  })
})

describe('the folder picker', () => {
  it('lists the folders under home, sorted, without files or hidden folders', async () => {
    const home = scratch
    await reelforgeProject(join(home, 'dev', 'spAttI'))
    await mkdir(join(home, 'Documents'))
    await mkdir(join(home, '.cache'))
    await writeFile(join(home, 'notes.txt'), '')

    const top = await listFolders({ home })
    expect(top.path).toBe(home)
    expect(top.parent).toBeUndefined()
    expect(top.folders.map((folder) => folder.name)).toEqual(['dev', 'Documents'])

    const dev = await listFolders({ home, path: join(home, 'dev') })
    expect(dev.parent).toBe(home)
    expect(dev.folders).toEqual([{ name: 'spAttI', path: join(home, 'dev', 'spAttI'), project: true }])
  })

  it('never lists outside home unless the path was typed', async () => {
    const home = join(scratch, 'home')
    await mkdir(join(home, 'dev'), { recursive: true })
    await mkdir(join(scratch, 'elsewhere'))

    await expect(listFolders({ home, path: scratch })).rejects.toThrow('outside your home folder')
    await expect(listFolders({ home, path: join(home, '..', 'elsewhere') })).rejects.toThrow('outside your home folder')
    const typed = await listFolders({ home, path: join(scratch, 'elsewhere'), typed: true })
    expect(typed.path).toBe(join(scratch, 'elsewhere'))
  })

  it('refuses a relative or missing path', async () => {
    await expect(listFolders({ home: scratch, path: 'dev', typed: true })).rejects.toThrow('absolute')
    await expect(listFolders({ home: scratch, path: join(scratch, 'gone') })).rejects.toThrow('Folder not found')
  })
})
