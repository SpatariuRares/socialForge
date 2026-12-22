import { defineConfig } from 'vitest/config'

// The golden cases run the command line in the folder of each case (process.chdir), as ReelForge
// reads relative paths from the working folder: forks, not worker threads, allow it.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], pool: 'forks', testTimeout: 60_000 },
})
