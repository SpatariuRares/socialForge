#!/usr/bin/env node
/**
 * Start Studio on macOS, Windows or Linux: build the web app when it is
 * missing or older than its sources, then run the server, both with this
 * Node and no shell. `npm start`, `start.sh` and `start.cmd` all come here.
 * It needs no settings: the environment is passed to the server unchanged.
 */
import { spawn } from 'node:child_process'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The sources of the web app build, relative to the package folder; the queue contract is imported from the repository root. */
const BUILD_SOURCES = ['src', 'shared', '../../contracts/queue', 'index.html', 'vite.config.ts', 'package.json']

/** The newest modification time under `path` (a file or a folder), 0 when it does not exist. */
export function newest(path) {
  if (!existsSync(path)) return 0
  const info = statSync(path)
  if (!info.isDirectory()) return info.mtimeMs
  return readdirSync(path).reduce((latest, name) => Math.max(latest, newest(join(path, name))), info.mtimeMs)
}

/** Whether the web app in `dist/` is missing or older than one of its sources. */
export function needsBuild(packageDir) {
  const built = join(packageDir, 'dist', 'index.html')
  if (!existsSync(built)) return true
  const builtAt = statSync(built).mtimeMs
  return BUILD_SOURCES.some((source) => newest(join(packageDir, source)) > builtAt)
}

/** Whether this Node runs Studio: 22.12 or later, 23 excluded (package.json `engines`). */
export function supportedNode(version) {
  const [major, minor] = version.split('.').map(Number)
  return major >= 24 || (major === 22 && minor >= 12)
}

/**
 * Pass a stop signal on to `child`, once per signal. A Ctrl+C typed in a
 * terminal already reaches the child (same process group): passing it on
 * would be a second one.
 */
export function signalForwarder(child, { terminal }) {
  const sent = new Set()
  return (signal) => {
    if (sent.has(signal) || (signal === 'SIGINT' && terminal)) return
    sent.add(signal)
    child.kill(signal)
  }
}

/** Run `node <args>` in the package folder, Ctrl+C passed on; resolves with its exit code. */
function node(args, packageDir) {
  return new Promise((done) => {
    const child = spawn(process.execPath, args, { cwd: packageDir, env: { ...process.env, INIT_CWD: process.env.INIT_CWD ?? process.cwd() }, stdio: 'inherit' })
    const forward = signalForwarder(child, { terminal: Boolean(process.stdin.isTTY) })
    process.on('SIGINT', forward)
    process.on('SIGTERM', forward)
    child.on('exit', (code, signal) => {
      process.off('SIGINT', forward)
      process.off('SIGTERM', forward)
      done(code ?? (signal ? 1 : 0))
    })
  })
}

async function main() {
  const packageDir = fileURLToPath(new URL('..', import.meta.url))
  if (!supportedNode(process.versions.node)) {
    console.error(`Studio: Node.js ${process.versions.node} is not supported: install Node.js 22.12 or later (24 recommended).`)
    process.exit(1)
  }
  const vite = join(packageDir, 'node_modules', 'vite', 'bin', 'vite.js')
  if (!existsSync(vite) || !existsSync(join(packageDir, 'node_modules', 'tsx'))) {
    console.error(`Studio: the dependencies are not installed. Run "npm ci" in ${packageDir} first.`)
    process.exit(1)
  }
  if (needsBuild(packageDir)) {
    const code = await node([vite, 'build'], packageDir)
    if (code !== 0) process.exit(code)
  }
  process.exit(await node(['--import', 'tsx', join('server', 'main.ts')], packageDir))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
