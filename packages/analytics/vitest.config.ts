import { defineConfig } from 'vitest/config'

export default defineConfig({
  // The report's tests (Node) and the collector Worker's tests (worker/test).
  test: { include: ['test/**/*.test.ts', 'worker/test/**/*.test.ts'] },
})
