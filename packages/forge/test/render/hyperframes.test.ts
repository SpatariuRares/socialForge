/**
 * The HyperFrames side that the golden cases cannot reach: the version pinned by a project, the
 * browser the renders use and `browser ensure`, which never downloads in a test (a fake installer
 * stands in for `hyperframes browser ensure`).
 */

import { chmodSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { RenderError } from '../../src/render/errors.ts'
import { appDataDir, binary, browserHome, browserPath, BUNDLED, check, ensureBrowser, FROM_CACHE, FROM_ENV, hyperframes, installedBrowser, layoutProblems, NO_BROWSER, pinned, runEnv, type Spawner } from '../../src/render/hyperframes.ts'
import { main } from '../../src/render/cli.ts'

const top = realpathSync(mkdtempSync(join(tmpdir(), 'render-hf-')))
afterAll(() => rmSync(top, { recursive: true, force: true }))
let n = 0
const folder = (): string => {
  const found = join(top, `t-${++n}`)
  mkdirSync(found, { recursive: true })
  return found
}

// The version folder's prefix and the folder inside it, by platform and arch.
const SHELL: Readonly<Record<string, readonly [string, string]>> = {
  'darwin/arm64': ['mac_arm', 'chrome-headless-shell-mac-arm64'],
  'darwin/x64': ['mac', 'chrome-headless-shell-mac-x64'],
  'linux/x64': ['linux', 'chrome-headless-shell-linux64'],
}
const HOST = `${process.platform}/${process.arch}`

/** A chrome-headless-shell of `version` where `browser ensure` puts it under `home` on `platform`. */
function installed(home: string, version: string, platform = 'darwin/arm64'): string {
  const [prefix, inner] = SHELL[platform]!
  const path = join(home, '.cache/hyperframes/chrome/chrome-headless-shell', `${prefix}-${version}`, inner, 'chrome-headless-shell')
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, '#!/bin/sh\n')
  chmodSync(path, 0o755)
  return path
}

describe('the version of HyperFrames', () => {
  it('is the bundled one, run as node <bin>', () => {
    expect(BUNDLED).toBe('0.8.204')
    expect(binary()).toMatch(/node_modules\/hyperframes\/bin\/hyperframes\.mjs$/)
  })

  it('warns in one line when the project pins another one, and runs the bundled one', () => {
    const project = folder()
    writeFileSync(join(project, 'package.json'), '{"scripts": {"check": "npx --yes hyperframes@0.8.100 check"}}')
    const lines: string[] = []
    expect(pinned(project, (line) => lines.push(line))).toBe('0.8.100')
    expect(lines).toEqual([`${project}/package.json: pins hyperframes@0.8.100, the render runs the bundled hyperframes@0.8.204`])
  })

  it('says nothing for the bundled pin', () => {
    const project = folder()
    writeFileSync(join(project, 'package.json'), '{"scripts": {"a": "npx --yes hyperframes@0.8.204 check", "b": "npx --yes hyperframes@0.8.204 render"}}')
    const lines: string[] = []
    pinned(project, (line) => lines.push(line))
    expect(lines).toEqual([])
  })

  it('stops, as ReelForge does, without one pin', () => {
    const project = folder()
    expect(() => pinned(project, () => {})).toThrow(`${project}/package.json: the scripts must pin one HyperFrames, as hyperframes@<version> (found: none)`)
    writeFileSync(join(project, 'package.json'), '{"scripts": {"a": "hyperframes@0.8.1 x", "b": "hyperframes@0.8.2 y"}}')
    expect(() => pinned(project, () => {})).toThrow('(found: 0.8.1, 0.8.2)')
  })

  it('stops on a failing command with its last line', async () => {
    const project = folder()
    writeFileSync(join(project, 'package.json'), '{"x": "hyperframes@0.8.204"}')
    const failing: Spawner = async () => ({ status: 3, stdout: '', stderr: 'one\nno browser here\n' })
    await expect(hyperframes(failing, project, ['render', '--output', 'x.mp4'], () => {}, top)).rejects.toThrow(`${project}: hyperframes render failed (exit 3: no browser here)`)
  })

  it('reads the check report and its findings', async () => {
    const project = folder()
    writeFileSync(join(project, 'package.json'), '{"x": "hyperframes@0.8.204"}')
    const garbled: Spawner = async () => ({ status: 0, stdout: 'not json', stderr: '' })
    await expect(check(garbled, project, 'p/carousel', () => {}, top)).rejects.toThrow('p/carousel: the HyperFrames check gave no JSON report')
    expect(layoutProblems({ layout: { findings: [{ time: 0.05, message: 'm', severity: 'warning' }, { time: 1, message: 'i', severity: 'info' }] } })).toEqual(['0.1 s, : m'])
    expect(layoutProblems({})).toEqual([])
  })
})

describe('the browser', () => {
  it('lives in the app data folder of Social Forge', () => {
    expect(appDataDir({}, 'darwin', '/Users/a')).toBe('/Users/a/Library/Application Support/Social Forge Studio')
    expect(appDataDir({}, 'linux', '/home/a')).toBe('/home/a/.config/social-forge-studio')
    expect(appDataDir({ XDG_CONFIG_HOME: '/x' }, 'linux', '/home/a')).toBe('/x/social-forge-studio')
    expect(appDataDir({ STUDIO_APP_DATA: '/data' }, 'darwin', '/Users/a')).toBe('/data')
    expect(browserHome({ STUDIO_APP_DATA: '/data' })).toBe('/data/browser')
  })

  const host = process.platform === 'darwin' && process.arch === 'arm64'

  it('is HYPERFRAMES_BROWSER_PATH when set, said on stderr, before the app data and the cache', () => {
    const chrome = join(folder(), 'chrome')
    writeFileSync(chrome, 'x')
    const [data, home] = [folder(), folder()]
    installed(join(data, 'browser'), '152.0.7977.30')
    installed(home, '152.0.7977.30')
    const said: string[] = []
    expect(browserPath({ HYPERFRAMES_BROWSER_PATH: chrome, STUDIO_APP_DATA: data, HOME: home }, (line) => said.push(line))).toBe(chrome)
    expect(said).toEqual([FROM_ENV(chrome)])
    expect(() => browserPath({ HYPERFRAMES_BROWSER_PATH: '/nowhere/chrome', HOME: home }, () => {})).toThrow('HYPERFRAMES_BROWSER_PATH: /nowhere/chrome does not exist')
  })

  it('is the newest one `browser ensure` installed, before the cache, and says nothing', () => {
    const [data, home] = [folder(), folder()]
    installed(join(data, 'browser'), '150.0.7871.124')
    const newest = installed(join(data, 'browser'), '152.0.7977.30')
    installed(home, '153.0.0.1')
    expect(installedBrowser(join(data, 'browser'), 'darwin', 'arm64')).toBe(newest)
    const said: string[] = []
    if (host) expect(browserPath({ STUDIO_APP_DATA: data, HOME: home }, (line) => said.push(line))).toBe(newest)
    expect(said).toEqual([])
  })

  it("is the newest one of the host's platform in HyperFrames' own cache, said on stderr, which it leaves as it is", () => {
    const [data, home] = [folder(), folder()]
    installed(home, '150.0.7871.124')
    const newest = installed(home, '152.0.7977.30')
    // A newer one of another platform is not taken.
    const linux = join(home, '.cache/hyperframes/chrome/chrome-headless-shell/linux-160.0.0.0/chrome-headless-shell-linux64/chrome-headless-shell')
    mkdirSync(join(linux, '..'), { recursive: true })
    writeFileSync(linux, 'x')
    expect(installedBrowser(home, 'darwin', 'arm64')).toBe(newest)
    expect(installedBrowser(home, 'linux', 'x64')).toBe(linux)
    const before = readdirSync(join(home, '.cache/hyperframes/chrome/chrome-headless-shell')).sort()
    const said: string[] = []
    if (host) {
      expect(browserPath({ STUDIO_APP_DATA: data, HOME: home }, (line) => said.push(line))).toBe(newest)
      expect(said).toEqual([FROM_CACHE(newest)])
    }
    expect(readdirSync(join(home, '.cache/hyperframes/chrome/chrome-headless-shell')).sort()).toEqual(before)
    expect(readdirSync(data)).toEqual([])
  })

  it('is missing: the render stops before it starts, naming the command and the variable', () => {
    const [data, home] = [folder(), folder()]
    const message = NO_BROWSER(join(data, 'browser'))
    expect(() => browserPath({ STUDIO_APP_DATA: data, HOME: home })).toThrow(RenderError)
    expect(() => browserPath({ STUDIO_APP_DATA: data, HOME: home })).toThrow(message)
    expect(message.split('\n')).toHaveLength(1)
    expect(message).toContain('forge-render browser ensure')
    expect(message).toContain('HYPERFRAMES_BROWSER_PATH')
  })

  it('goes to every run, with no update check, auto install nor telemetry', () => {
    const env = runEnv('/b/chrome', { PATH: '/bin' })
    expect(env).toEqual({ PATH: '/bin', HYPERFRAMES_BROWSER_PATH: '/b/chrome', HYPERFRAMES_NO_UPDATE_CHECK: '1', HYPERFRAMES_NO_AUTO_INSTALL: '1', HYPERFRAMES_NO_TELEMETRY: '1', DO_NOT_TRACK: '1' })
  })
})

describe('browser ensure', () => {
  it.skipIf(!SHELL[HOST])('runs `hyperframes browser ensure` with the app data folder as its home and no browser of its own', async () => {
    const data = folder()
    let put = ''
    const asked: Array<{ args: readonly string[]; env: NodeJS.ProcessEnv }> = []
    const found = await ensureBrowser({ STUDIO_APP_DATA: data, HOME: '/Users/a', HYPERFRAMES_BROWSER_PATH: '/x', PRODUCER_HEADLESS_SHELL_PATH: '/y', PATH: '/bin' }, async (args, env) => {
      asked.push({ args, env })
      put = installed(env.HOME!, '152.0.7977.30', HOST)
      return 0
    })
    expect(asked).toHaveLength(1)
    expect(asked[0]!.args).toEqual(['browser', 'ensure'])
    const env = asked[0]!.env
    expect(env.HOME).toBe(join(data, 'browser'))
    expect(env.USERPROFILE).toBe(join(data, 'browser'))
    expect(env.HYPERFRAMES_BROWSER_PATH).toBeUndefined()
    expect(env.PRODUCER_HEADLESS_SHELL_PATH).toBeUndefined()
    expect(env.PATH).toBe('/bin')
    expect(env.HYPERFRAMES_NO_TELEMETRY).toBe('1')
    expect(env.DO_NOT_TRACK).toBe('1')
    expect(put).toContain(join(data, 'browser/.cache/hyperframes/chrome'))
    expect(found).toBe(put)
  })

  it('stops when the install fails or leaves no browser', async () => {
    const data = folder()
    await expect(ensureBrowser({ STUDIO_APP_DATA: data }, async () => 1)).rejects.toThrow(`hyperframes browser ensure failed (exit 1): the browser is not in ${join(data, 'browser')}`)
    await expect(ensureBrowser({ STUDIO_APP_DATA: data }, async () => 0)).rejects.toThrow(`hyperframes browser ensure put no chrome-headless-shell in ${join(data, 'browser')}`)
  })

  it.skipIf(!SHELL[HOST])('is a command, which prints where the browser went', async () => {
    const data = folder()
    let put = ''
    let stdout = ''
    let stderr = ''
    const io = { stdout: (text: string) => void (stdout += text), stderr: (text: string) => void (stderr += text) }
    const installer = async (_args: readonly string[], env: NodeJS.ProcessEnv): Promise<number> => {
      put = installed(env.HOME!, '152.0.7977.30', HOST)
      return 0
    }
    const exit = await main(['browser', 'ensure'], io, { cwd: data, env: { STUDIO_APP_DATA: data }, installer })
    expect(stderr).toBe(`forge-render: installing the browser of HyperFrames into ${join(data, 'browser')}\n`)
    expect(exit).toBe(0)
    expect(stdout).toBe(put + '\n')
    expect(await main(['browser'], io, { cwd: data, installer })).toBe(2)
    expect(await main(['browser', 'path'], io, { cwd: data, installer })).toBe(2)
  })
})

describe('a render without a browser', () => {
  it('stops with one line naming browser ensure and HYPERFRAMES_BROWSER_PATH', async () => {
    const { HyperFrames } = await import('../../src/render/renderer.ts')
    const data = folder()
    const project = folder()
    writeFileSync(join(project, 'package.json'), '{"x": "hyperframes@0.8.204"}')
    const renderer = new HyperFrames({ cwd: project, env: { STUDIO_APP_DATA: data, HOME: folder() }, scope: {} as never })
    await expect(renderer.check(project, 'p/reel')).rejects.toThrow(NO_BROWSER(join(data, 'browser')))
  })
})
