import { defineConfig } from 'vitest/config'
import path from 'path'

export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  test: {
    // Off unless run with --coverage (`pnpm coverage`, CI). Thresholds sit ~2 points under
    // the coverage measured on main 98bd340, so a regression fails the run.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/test/**',
        'src/harness/**',
        'src/**/*.d.ts',
        // Registry blocks, hooks and libs copied byte-for-byte from frontend;
        // they are tested there, and the app's own tests cover how it uses them.
        'src/components/{app-shell,app-switcher,empty-page,login,page-header,settings-page}.tsx',
        'src/hooks/use-{theme,font}-preference.ts',
        'src/lib/{theme-preference,font-preference,nav-link}.{ts,tsx}',
      ],
      reporter: ['text-summary', 'json-summary'],
      thresholds: { lines: 86, branches: 87, functions: 88, statements: 85 },
    },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: false,
  },
})
