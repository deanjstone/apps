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
  // Test-only Supabase placeholders, so the tests need no tracked `.env.test` (which the cut recipe's
  // `.env.*` rule drops). Values are invented and match the old fixture file.
  define: {
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify('https://test.supabase.co'),
    'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify('test-anon-key'),
  },
  test: {
    // Off unless run with --coverage (`pnpm coverage`, CI). Thresholds sit ~2 points under
    // the coverage measured on main 98bd340, so a regression fails the run.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**', 'src/harness/**', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary'],
      thresholds: { lines: 47, branches: 32, functions: 44, statements: 46 },
    },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
    // Budgets for a loaded runner: a cold first render took 1.2-1.8 s and a
    // 24-key user.type blew a hardcoded 10 s test timeout. CI passes --testTimeout=30000; this
    // gives local runs the same. No test sets its own timeout, which would override both.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
})
