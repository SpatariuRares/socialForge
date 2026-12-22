import { configDefaults, defineConfig } from 'vitest/config'

// One project per package the engine was split into before packages/forge: each keeps the
// settings its own vitest.config.ts had (pool, timeout, setup file, the Windows excludes), so
// every suite runs as it did. `npx vitest run --project <name>` runs one.
//
// The Windows excludes: the tests that make fake programs as `#!/bin/sh` scripts (or need POSIX
// permissions) are skipped on Windows.
const windows = process.platform === 'win32'
const POSIX_ONLY = (...files: string[]): string[] => [...configDefaults.exclude, ...(windows ? files : [])]

// The tests that run a bin from its TypeScript sources with Node (content's hook-check, the
// forge-content and forge-compose bins): those sources now import the other areas' sources, not
// their builds, and a few of them use parameter properties, which Node's type stripping alone
// does not run. The children of these tests get --experimental-transform-types.
const SOURCES = { NODE_OPTIONS: [process.env.NODE_OPTIONS, '--experimental-transform-types'].filter(Boolean).join(' ') }

export default defineConfig({
  test: {
    projects: [
      { extends: false, test: { name: 'pyformat', include: ['test/util/pyformat.test.ts'] } },
      { extends: false, test: { name: 'media', include: ['test/media/**/*.test.ts'] } },
      { extends: false, test: { name: 'project', include: ['test/project/**/*.test.ts'] } },
      { extends: false, test: { name: 'assets-read', include: ['test/assets/**/*.test.ts'], pool: 'forks', testTimeout: 60_000 } },
      { extends: false, test: { name: 'presenter', include: ['test/reel/presenter/**/*.test.ts'], testTimeout: 120_000 } },
      { extends: false, test: { name: 'tool-lookup', include: ['test/util/lookup.test.ts'], exclude: POSIX_ONLY('test/util/lookup.test.ts') } },
      {
        extends: false,
        test: {
          name: 'media-gen',
          include: ['test/images/**/*.test.ts', 'test/reel/*.test.ts'],
          exclude: POSIX_ONLY('test/images/images.test.ts', 'test/images/tools.test.ts', 'test/reel/golden.test.ts'),
          // Keeps every test away from the real credential store and the real codex and agy.
          setupFiles: ['test/images/setup.ts'],
          testTimeout: 60_000,
        },
      },
      { extends: false, test: { name: 'models', include: ['test/models/**/*.test.ts'] } },
      { extends: false, test: { name: 'reader-test', include: ['test/reader/**/*.test.ts', 'test/carousel/**/*.test.ts'], pool: 'forks', testTimeout: 60_000 } },
      {
        extends: false,
        test: {
          name: 'repository',
          include: ['test/repository/**/*.test.ts'],
          exclude: POSIX_ONLY('test/repository/repository.test.ts', 'test/repository/golden.test.ts'),
          pool: 'forks',
          testTimeout: 60_000,
        },
      },
      { extends: false, test: { name: 'content', include: ['test/content/**/*.test.ts'], pool: 'forks', testTimeout: 60_000, env: SOURCES } },
      { extends: false, test: { name: 'compose', include: ['test/compose/**/*.test.ts'], pool: 'forks', testTimeout: 60_000, env: SOURCES } },
      { extends: false, test: { name: 'render', include: ['test/render/**/*.test.ts'], exclude: POSIX_ONLY('test/render/hyperframes.test.ts'), pool: 'forks', testTimeout: 60_000 } },
      { extends: false, test: { name: 'reelforge', include: ['test/cli/**/*.test.ts'], exclude: POSIX_ONLY('test/cli/hook.test.ts'), pool: 'forks', testTimeout: 60_000, env: SOURCES } },
      // The areas every format shares never import from reel/ or carousel/.
      { extends: false, test: { name: 'boundaries', include: ['test/boundaries.test.ts'] } },
    ],
  },
})
