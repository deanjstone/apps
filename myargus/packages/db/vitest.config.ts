import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // beforeAll cold-starts PGlite and replays migrations. On the shared self-hosted
    // runner, with every workspace testing in parallel, that has taken 34s
    // Shared runners are slow, so hooks get far more than vitest's 10s default.
    hookTimeout: 120_000,
    // The package's subject is SQL (test/), so this mostly reports src/ types.
    // Off unless run with --coverage (`pnpm coverage`): a baseline report, no thresholds.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/harness/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary'],
    },
  },
})
