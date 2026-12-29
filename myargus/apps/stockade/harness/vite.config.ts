import { defineConfig, mergeConfig, type Plugin } from 'vite'
import path from 'path'
import baseConfig from '../vite.config'

// Dev-only harness: `pnpm --filter @myargus/stockade harness`, then open
// http://localhost:5176/ (add `?scenario=empty|signed-out`). Swaps lib/supabase.ts for a
// fixture fake that is already signed in and serves a made-up inventory from memory, so the
// real pages run without Supabase. `vite build` uses vite.config.ts only, so none of this
// ships.

const app = path.resolve(__dirname, '..')
const FAKES = new Map([[path.join(app, 'src/lib/supabase.ts'), path.join(__dirname, 'fakes/supabase.ts')]])

function harnessFakes(): Plugin {
  return {
    name: 'stockade-harness-fakes',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || importer.includes(`${path.sep}harness${path.sep}fakes${path.sep}`)) return null
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved ? (FAKES.get(resolved.id) ?? null) : null
    },
  }
}

export default mergeConfig(
  baseConfig,
  defineConfig({
    root: app,
    plugins: [harnessFakes()],
    server: { port: 5176, strictPort: true },
  }),
)
