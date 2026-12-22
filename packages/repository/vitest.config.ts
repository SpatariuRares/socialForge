import { configDefaults, defineConfig } from 'vitest/config'

// The golden cases run the command line in the folder of each case (process.chdir), as ReelForge
// reads relative paths from the working folder: forks, not worker threads, allow it.
// Skipped on Windows, not removed from CI: these tests make fake git and shell programs as
// `#!/bin/sh` scripts, and compare git file modes, which Git for Windows does not keep
// (core.filemode).
// Windows cannot run them; the code they cover has no Windows-only path of its own.
const POSIX_ONLY = process.platform === 'win32' ? ['test/repository.test.ts', 'test/golden.test.ts'] : []

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], exclude: [...configDefaults.exclude, ...POSIX_ONLY], pool: 'forks', testTimeout: 60_000 },
})
