// The `prepare` of the packages that link others of this repository (`file:` dependencies): it
// builds every package the current one links, depth first, then the current one. npm runs the
// prepare of every linked package at the same time, and two of them would install or build the
// same package at once (`pyformat` under `media` and `project`, `project` under `presenter`), so
// the work is done under a lock, packages/.prepare.lock, one prepare at a time; a package whose
// build is newer than its sources and its links is not built again.
//
//     "prepare": "node ../prepare-linked.mjs"
import { execSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const LOCK = join(dirname(fileURLToPath(import.meta.url)), '.prepare.lock')
const STAMP = join('dist', '.prepared')
const WAIT = 15 * 60_000

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

function acquire() {
  const until = Date.now() + WAIT
  for (;;) {
    try {
      mkdirSync(LOCK)
      writeFileSync(join(LOCK, 'pid'), String(process.pid))
      return
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
    // A lock whose holder is gone (an install killed half way) is taken over. Only ESRCH says the
    // process is gone: EPERM means it exists under another user, so the lock is still held.
    let holder = NaN
    try {
      holder = Number(readFileSync(join(LOCK, 'pid'), 'utf8'))
    } catch {}
    if (holder) {
      try {
        process.kill(holder, 0)
      } catch (error) {
        if (error.code === 'ESRCH') {
          rmSync(LOCK, { recursive: true, force: true })
          continue
        }
      }
    }
    if (Date.now() > until) throw new Error(`${LOCK} is still held after ${WAIT / 60_000} minutes: remove it if no install is running`)
    sleep(200)
  }
}

/** The newest modification time under `path` (a file or a folder), node_modules and dist aside. */
function newest(path) {
  if (!existsSync(path)) return 0
  const stat = statSync(path)
  if (!stat.isDirectory()) return stat.mtimeMs
  let found = 0
  for (const entry of readdirSync(path)) {
    if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) continue
    found = Math.max(found, newest(join(path, entry)))
  }
  return found
}

const built = new Map()

/** Builds the package in `folder` after the packages it links; the time of its build. */
function prepare(folder) {
  if (built.has(folder)) return built.get(folder)
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'))
  const links = Object.values({ ...manifest.dependencies, ...manifest.devDependencies })
    .filter((spec) => typeof spec === 'string' && spec.startsWith('file:'))
    .map((spec) => resolve(folder, spec.slice('file:'.length)))
  const linked = Math.max(0, ...links.map(prepare))
  const run = (command) => execSync(command, { cwd: folder, stdio: 'inherit' })
  if (!existsSync(join(folder, 'node_modules', 'typescript')) && (manifest.devDependencies?.typescript || manifest.dependencies?.typescript)) {
    run('npm ci --ignore-scripts')
  }
  const stamp = join(folder, STAMP)
  let time = existsSync(stamp) ? statSync(stamp).mtimeMs : 0
  if (manifest.scripts?.build && time <= Math.max(newest(folder), linked)) {
    run('npm run build')
    mkdirSync(join(folder, 'dist'), { recursive: true })
    writeFileSync(stamp, '')
    time = statSync(stamp).mtimeMs
  }
  built.set(folder, time)
  return time
}

acquire()
try {
  prepare(resolve(process.cwd()))
} finally {
  rmSync(LOCK, { recursive: true, force: true })
}
