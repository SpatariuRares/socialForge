/**
 * The HyperFrames CLI, the only place that runs it (ReelForge's `hyperframes_command`,
 * `hyperframes` and the HyperFrames methods that call it). One version: the hyperframes this
 * package depends on (0.8.204), run as `node <its bin>` with the running Node, never `npx`.
 * `hyperframes/api` has only transcribe and removeBackground, so every operation here goes through
 * the CLI, with the arguments ReelForge gives `npx --yes hyperframes@<pin>`:
 *
 *     check --json                                  # the check, its layout findings
 *     render --output <target>                      # the reel, an animated slide
 *     snapshot --at <times> --no-end --output <dir> # the slides, the image, a Three.js still
 *     browser ensure                                # forge-render browser ensure
 *
 * The browser, in this order: HYPERFRAMES_BROWSER_PATH when set; the chrome-headless-shell that
 * `forge-render browser ensure` installed in the app data folder; the newest one in HyperFrames'
 * own cache, ~/.cache/hyperframes/chrome (read only: nothing is written, copied or deleted there).
 * The first and the last are said in one line on stderr. Every run gets it as
 * HYPERFRAMES_BROWSER_PATH, so HyperFrames never looks for one nor downloads one; without one the
 * render stops before it starts. The update check, the auto install and the telemetry of
 * HyperFrames are off (HYPERFRAMES_NO_TELEMETRY=1, DO_NOT_TRACK=1).
 */

import { spawn } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir } from 'node:os'
import { dirname, join, posix, resolve as resolveNative, win32 } from 'node:path'
import { pypath } from '@social-forge/project'
import { fixed } from '@social-forge/pyformat'
import { RenderError } from './errors.ts'

/** The HyperFrames version this package runs. */
export const BUNDLED = '0.8.204'
/** The version a script of package.json pins: `npx --yes hyperframes@0.8.204 check`. */
const PINNED = /\bhyperframes@(\d[\w.+-]*)/g

/** The bin of the bundled hyperframes. */
export function binary(): string {
  const manifest = createRequire(import.meta.url).resolve('hyperframes/package.json')
  const bin = (JSON.parse(readFileSync(manifest, 'utf8')) as { bin: Record<string, string> }).bin.hyperframes!
  return join(dirname(manifest), bin)
}

/** What a run of HyperFrames gave. */
export interface Done {
  status: number
  stdout: string
  stderr: string
}

/** How HyperFrames is run: `args` after `hyperframes`, from `cwd`. The default runs the bundled
 * bin with the browser found (`browserPath`); a test gives a fake that records the calls. */
export type Spawner = (args: readonly string[], cwd: string) => Promise<Done>

/** The app data folder of Social Forge (packages/studio's): STUDIO_APP_DATA, or the system's. */
export function appDataDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  const override = env.STUDIO_APP_DATA?.trim()
  if (override) return resolveNative(override)
  if (platform === 'win32') return win32.join(env.APPDATA?.trim() || win32.join(home, 'AppData', 'Roaming'), 'Social Forge Studio')
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'Social Forge Studio')
  return posix.join(env.XDG_CONFIG_HOME?.trim() || posix.join(home, '.config'), 'social-forge-studio')
}

/** Where `browser ensure` installs: HyperFrames' own cache (~/.cache/hyperframes/chrome) under
 * this folder, which is the home it runs with. */
export function browserHome(env: NodeJS.ProcessEnv = process.env): string {
  return join(appDataDir(env), 'browser')
}

// The executable inside a chrome-headless-shell folder, by platform and arch (HyperFrames').
const EXECUTABLES: Readonly<Record<string, readonly [string, string]>> = {
  'darwin/arm64': ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell'],
  'darwin/x64': ['chrome-headless-shell-mac-x64', 'chrome-headless-shell'],
  'linux/x64': ['chrome-headless-shell-linux64', 'chrome-headless-shell'],
  'win32/ia32': ['chrome-headless-shell-win32', 'chrome-headless-shell.exe'],
  'win32/x64': ['chrome-headless-shell-win64', 'chrome-headless-shell.exe'],
}

const usable = (path: string): boolean => {
  try {
    const stat = statSync(path)
    return stat.isFile() && stat.size > 0
  } catch {
    return false
  }
}

/** The chrome-headless-shell `browser ensure` installed under `home`, the newest version first;
 * null without one. */
export function installedBrowser(home: string, platform: string = process.platform, arch: string = process.arch): string | null {
  const executable = EXECUTABLES[`${platform}/${arch}`]
  const folder = join(home, '.cache', 'hyperframes', 'chrome', 'chrome-headless-shell')
  if (!executable || !existsSync(folder)) return null
  const version = (name: string): number[] => name.slice(name.indexOf('-') + 1).split('.').map((part) => Number.parseInt(part, 10) || 0)
  const newest = (a: string, b: string): number => {
    const [x, y] = [version(a), version(b)]
    for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0)
    return 0
  }
  for (const name of readdirSync(folder).sort(newest)) {
    const path = join(folder, name, ...executable)
    if (usable(path)) return path
  }
  return null
}

/** The line a render without a browser stops with. */
export const NO_BROWSER = (home: string): string =>
  `no browser for HyperFrames: run forge-render browser ensure (it downloads chrome-headless-shell into ${home}), or set HYPERFRAMES_BROWSER_PATH to a Chrome or Chromium`

/** The user's home, as `env` gives it (HOME, USERPROFILE), else the system's. */
const homeOf = (env: NodeJS.ProcessEnv): string => env.HOME?.trim() || env.USERPROFILE?.trim() || homedir()

/** The line on stderr when the browser comes from HYPERFRAMES_BROWSER_PATH. */
export const FROM_ENV = (path: string): string => `forge-render: the browser is HYPERFRAMES_BROWSER_PATH, ${path}`
/** The line on stderr when the browser comes from HyperFrames' own cache. */
export const FROM_CACHE = (path: string): string => `forge-render: the browser is HyperFrames' own, ${path}`

/** The browser the renders use: HYPERFRAMES_BROWSER_PATH, else the one `browser ensure`
 * installed in the app data folder, else the newest one in HyperFrames' own cache
 * (~/.cache/hyperframes/chrome, only read); stops without one. The first and the last are said on
 * `warn`. */
export function browserPath(env: NodeJS.ProcessEnv = process.env, warn: (line: string) => void = (line) => void process.stderr.write(line + '\n')): string {
  const given = env.HYPERFRAMES_BROWSER_PATH?.trim()
  if (given) {
    if (!existsSync(given)) throw new RenderError(`HYPERFRAMES_BROWSER_PATH: ${given} does not exist`)
    warn(FROM_ENV(given))
    return given
  }
  const home = browserHome(env)
  const found = installedBrowser(home)
  if (found !== null) return found
  const cached = installedBrowser(homeOf(env))
  if (cached !== null) {
    warn(FROM_CACHE(cached))
    return cached
  }
  throw new RenderError(NO_BROWSER(home))
}

/** Runs `node <bin> <args>` from `cwd` with `env`; `inherit` shows its output as it goes. */
export function run(args: readonly string[], cwd: string, env: NodeJS.ProcessEnv, inherit = false): Promise<Done> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [binary(), ...args], { cwd, env, stdio: inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'] })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout?.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr?.on('data', (chunk: Buffer) => err.push(chunk))
    child.on('error', reject)
    child.on('close', (code, signal) => resolve({ status: code ?? (signal ? 1 : 0), stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') }))
  })
}

/** What every HyperFrames run gets: no update check, no auto install, no telemetry. */
export const QUIET: Readonly<Record<string, string>> = {
  HYPERFRAMES_NO_UPDATE_CHECK: '1',
  HYPERFRAMES_NO_AUTO_INSTALL: '1',
  HYPERFRAMES_NO_TELEMETRY: '1',
  DO_NOT_TRACK: '1',
}

/** The environment of a run: the browser given, no update check, auto install nor telemetry. */
export function runEnv(browser: string, env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, HYPERFRAMES_BROWSER_PATH: browser, ...QUIET }
}

/** The default Spawner: the bundled bin, with the browser looked up once, at the first run. */
export function defaultSpawner(env: NodeJS.ProcessEnv = process.env, warn?: (line: string) => void): Spawner {
  let browser: string | null = null
  return async (args, cwd) => {
    browser ??= browserPath(env, warn)
    return run(args, cwd, runEnv(browser, env))
  }
}

/** The HyperFrames version the scripts of the project's package.json pin, as ReelForge reads it:
 * it stops unless they pin exactly one. A pin other than the bundled version is said in one line
 * on `warn`; the bundled one runs. */
export function pinned(project: string, warn: (line: string) => void): string {
  const file = pypath.join(project, 'package.json')
  const text = pypath.isFile(file) ? pypath.readText(file) : ''
  const versions = [...new Set([...text.matchAll(PINNED)].map((m) => m[1]!))].sort()
  if (versions.length !== 1) {
    throw new RenderError(`${file}: the scripts must pin one HyperFrames, as hyperframes@<version> (found: ${versions.join(', ') || 'none'})`)
  }
  if (versions[0] !== BUNDLED) warn(`${file}: pins hyperframes@${versions[0]}, the render runs the bundled hyperframes@${BUNDLED}`)
  return versions[0]!
}

/** HyperFrames on `project` with `args` (ReelForge's `hyperframes`): it must succeed. */
export async function hyperframes(spawner: Spawner, project: string, args: readonly string[], warn: (line: string) => void, cwd: string): Promise<Done> {
  pinned(project, warn)
  const done = await spawner(args, pypath.isAbsolute(project) ? project : pypath.join(cwd, project))
  if (done.status !== 0) {
    const last = done.stderr.trim().split('\n').pop()?.trim()
    throw new RenderError(`${project}: hyperframes ${args[0]} failed (exit ${done.status}${last ? `: ${last}` : ''})`)
  }
  return done
}

/** The check of the project: it stops if it fails, and on the cut or misplaced texts it reports
 * as warnings. */
export async function check(spawner: Spawner, project: string, label: string, warn: (line: string) => void, cwd: string): Promise<void> {
  pinned(project, warn)
  const done = await spawner(['check', '--json'], pypath.isAbsolute(project) ? project : pypath.join(cwd, project))
  if (done.status !== 0) throw new RenderError(`${label}: the HyperFrames check fails (.hyperframes/artifacts/checks/)`)
  let report: unknown
  try {
    report = JSON.parse(done.stdout)
  } catch {
    throw new RenderError(`${label}: the HyperFrames check gave no JSON report`)
  }
  const problems = layoutProblems(report)
  if (problems.length) throw new RenderError(`${label}: something goes out of its box\n` + problems.join('\n'))
}

interface Finding {
  time: number
  selector?: string
  message: string
  severity: string
}

/** The cut or misplaced texts the check reports as warnings or errors; the `info` ones (the
 * animated entrances) pass. */
export function layoutProblems(report: unknown): string[] {
  const layout = (report as { layout?: { findings?: Finding[] } } | null)?.layout
  return (layout?.findings ?? [])
    .filter((finding) => finding.severity === 'warning' || finding.severity === 'error')
    .map((finding) => `${fixed(Number(finding.time), 1)} s, ${finding.selector ?? ''}: ${finding.message}`)
}

/** How `browser ensure` runs HyperFrames: `node <bin> browser ensure` with `env`, its output
 * shown as it goes. A test gives a fake installer. */
export type Installer = (args: readonly string[], env: NodeJS.ProcessEnv) => Promise<number>

export const defaultInstaller: Installer = async (args, env) => (await run(args, process.cwd(), env, true)).status

/** `forge-render browser ensure`: HyperFrames' browser install (`hyperframes browser ensure`, its
 * progress on the terminal) into the app data folder, run with that folder as its home and
 * without HYPERFRAMES_BROWSER_PATH, so it finds or downloads its chrome-headless-shell there; the
 * path of the browser the renders will use. */
export async function ensureBrowser(env: NodeJS.ProcessEnv = process.env, installer: Installer = defaultInstaller): Promise<string> {
  const home = browserHome(env)
  const child: NodeJS.ProcessEnv = { ...env, HOME: home, USERPROFILE: home, ...QUIET }
  delete child.HYPERFRAMES_BROWSER_PATH
  delete child.PRODUCER_HEADLESS_SHELL_PATH
  const status = await installer(['browser', 'ensure'], child)
  if (status !== 0) throw new RenderError(`hyperframes browser ensure failed (exit ${status}): the browser is not in ${home}`)
  const found = installedBrowser(home)
  if (found === null) throw new RenderError(`hyperframes browser ensure put no chrome-headless-shell in ${home}`)
  return found
}
