import { defineConfig } from 'vitest/config'

// A mouth or eyelid cut searches the pose at 80 scales: a few seconds each.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], testTimeout: 120_000 },
})
