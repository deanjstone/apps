import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@myargus/db': path.resolve(import.meta.dirname, '../../packages/db/src/index.ts'),
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
  // The knowledge module runs PGlite and the embedding model in module workers:
  // Vite must not pre-bundle either, and the workers are built as ES modules.
  optimizeDeps: {
    exclude: ['@electric-sql/pglite', '@huggingface/transformers'],
  },
  worker: {
    format: 'es',
  },
})
