import { configDefaults, defineConfig } from 'vitest/config'

// test/setup.ts keeps every test away from the real keychain and the real codex and agy.
// Skipped on Windows, not removed from CI: these tests make fake codex, agy, ffmpeg and shell
// programs as `#!/bin/sh` scripts made executable with chmod.
// Windows cannot run them; the code they cover has no Windows-only path of its own.
const POSIX_ONLY = process.platform === 'win32' ? ['test/images.test.ts', 'test/tools.test.ts', 'test/golden.test.ts'] : []

export default defineConfig({
  test: { include: ['test/**/*.test.ts'], exclude: [...configDefaults.exclude, ...POSIX_ONLY], setupFiles: ['test/setup.ts'], testTimeout: 60_000 },
})
