import { defineConfig, mergeConfig, type Plugin } from 'vite'
import path from 'path'
import baseConfig from './vite.config'

// Dev-only harness: `pnpm --filter @myargus/reader harness`, then open
// http://localhost:5186/reader/ (add `?scenario=empty|signedout|slow`).
// Swaps lib/supabase.ts for a fixture fake that is already signed in and serves the
// reader schema from memory, so the real routes run without passkey sign-in or Supabase.
// `vite build` uses vite.config.ts only, so none of this ships.

const src = path.resolve(import.meta.dirname, 'src')
const FAKES = new Map([
  [path.join(src, 'lib/supabase.ts'), path.join(src, 'harness/fakes/supabase.ts')],
])

function harnessFakes(): Plugin {
  return {
    name: 'reader-harness-fakes',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || importer.includes(`${path.sep}harness${path.sep}fakes${path.sep}`)) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved ? (FAKES.get(resolved.id) ?? null) : null
    },
  }
}

export default mergeConfig(baseConfig, defineConfig({
  plugins: [harnessFakes()],
  server: { port: 5186, strictPort: true },
}))
