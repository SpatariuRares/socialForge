import { defineConfig } from 'vitest/config'

// test/setup.ts keeps every test away from the real keychain and the real codex and agy.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], setupFiles: ['test/setup.ts'], testTimeout: 60_000 },
})
