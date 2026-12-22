import { configDefaults, defineConfig } from 'vitest/config'

// Skipped on Windows, not removed from CI: these tests make fake programs and a fake login shell as
// `#!/bin/sh` scripts made executable with chmod.
// Windows cannot run them; the code they cover has no Windows-only path of its own.
const POSIX_ONLY = process.platform === 'win32' ? ['test/lookup.test.ts'] : []

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], exclude: [...configDefaults.exclude, ...POSIX_ONLY] },
})
