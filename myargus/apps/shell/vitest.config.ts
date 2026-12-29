import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@myargus/db': path.resolve(import.meta.dirname, '../../packages/db/src/index.ts'),
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    // Off unless run with --coverage (`pnpm coverage`, CI). Thresholds sit ~2 points under
    // the coverage measured on main 98bd340, so a regression fails the run.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/harness/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary'],
      thresholds: { lines: 66, branches: 62, functions: 54, statements: 63 },
    },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    // The knowledge module's first test to start an in-memory PGlite pays its WASM cold start:
    // ~1s locally, 5.5s on a GitHub runner, and 40s+ beside a vite build. The same cold start
    // lands in a beforeEach that opens the store (sync.test.ts hit the 10s hook default).
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
