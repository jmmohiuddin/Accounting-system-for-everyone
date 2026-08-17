import { defineConfig } from 'vitest/config';
import { TEST_WORKER_COUNT } from './test/global-setup.js';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // globalSetup builds one freshly migrated + seeded database PER WORKER, so
    // parallel suites can no longer contend for the same rows or observe each
    // other's committed writes (roadmap item 0.7 — see test/global-setup.ts for
    // the diagnosis). setupFiles then points each worker at its own database.
    // Order matters: globalSetup runs once per RUN, setupFiles once per FILE.
    globalSetup: ['./test/global-setup.ts'],
    setupFiles: ['./test/setup.ts'],
    // Pinned to exactly the number of worker databases global setup creates.
    // A worker without its own database finds nothing reachable and SKIPS its
    // whole suite instead of failing — tests that quietly stop running are the
    // worst outcome available here, so the two counts share one constant.
    maxWorkers: TEST_WORKER_COUNT,
    minWorkers: 1,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      exclude: ['**/node_modules/**', '**/dist/**', 'prisma/**'],
    },
  },
});
