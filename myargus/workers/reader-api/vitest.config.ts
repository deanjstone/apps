import path from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
  test: {
    // Off unless run with --coverage (`pnpm coverage`): a baseline report, no thresholds.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/harness/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary'],
    },
    environment: 'node',
  },
})
