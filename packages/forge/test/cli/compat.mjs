// npm run test:compat: the golden cases of every package that ported a command of `reelforge`,
// each written by ReelForge 0.16.0 with its fakes (the Renderer, HyperFrames, the Providers, git),
// run through the shim instead of the package's own main (REELFORGE_SHIM=1). ReelForge's own
// texts are expected byte for byte, wrong command lines included. It prints, per package, the
// tests that passed and failed, and per command how many command lines ran through the shim.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const FORGE = fileURLToPath(new URL('../..', import.meta.url))
const SUITES = [
  ['project', ['test/project/golden.test.ts']],
  ['presenter', ['test/reel/presenter/golden.test.ts']],
  ['media-gen', ['test/reel/golden.test.ts']],
  ['reader-test', ['test/carousel/golden.test.ts']],
  ['content', ['test/content/golden.test.ts', 'test/content/repository.test.ts']],
  ['compose', ['test/compose/golden.test.ts']],
  ['render', ['test/render/golden.test.ts']],
]
const ALIASES = { riferimento: 'reference', livello: 'loudness', illustrazione: 'illustration', immagine: 'image', espressioni: 'expressions' }
const OPTIONS = (arg) => arg === '--example' || arg === '--esempio' || arg.startsWith('--content=') || arg.startsWith('--out=')

const scratch = mkdtempSync(join(tmpdir(), 'reelforge-compat-'))
const commands = new Map()
let failed = 0
try {
  for (const [name, files] of SUITES) {
    const log = join(scratch, `${name}.log`)
    const report = join(scratch, `${name}.json`)
    const done = spawnSync('npx', ['vitest', 'run', '--project', name, ...files, '--reporter=json', `--outputFile=${report}`], {
      cwd: FORGE,
      env: { ...process.env, REELFORGE_SHIM: '1', REELFORGE_SHIM_LOG: log },
      encoding: 'utf8',
    })
    const result = existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null
    if (!result) {
      console.log(`${name}: no report (exit ${done.status})\n${done.stderr}`)
      failed++
      continue
    }
    console.log(`${name}: ${result.numPassedTests} passed, ${result.numFailedTests} failed, ${result.numPendingTests} skipped`)
    failed += result.numFailedTests
    if (result.numFailedTests) {
      for (const suite of result.testResults) for (const test of suite.assertionResults) if (test.status === 'failed') console.log(`  failed: ${test.fullName}`)
    }
    if (!existsSync(log)) continue
    for (const line of readFileSync(log, 'utf8').split('\n').filter(Boolean)) {
      const argv = JSON.parse(line.slice(line.indexOf('\t') + 1))
      const first = argv.find((arg) => !OPTIONS(arg)) ?? '(none)'
      const command = ALIASES[first] ?? first
      const key = command.startsWith('-') || !/^[a-z-]+$/.test(command) ? '(wrong command lines)' : command
      const seen = commands.get(key) ?? { runs: 0, packages: new Set() }
      seen.runs++
      seen.packages.add(name)
      commands.set(key, seen)
    }
  }
  console.log('\ncommand lines through reelforge, by command:')
  for (const [command, seen] of [...commands].sort()) console.log(`  ${command}: ${seen.runs} (${[...seen.packages].join(', ')})`)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
process.exitCode = failed ? 1 : 0
