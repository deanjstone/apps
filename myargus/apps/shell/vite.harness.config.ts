import { defineConfig, mergeConfig, type Plugin } from 'vite'
import path from 'path'
import baseConfig from './vite.config'
import { HARNESS_AGENT_ENGINE_URL } from './src/harness/fixtures'

// Dev-only harness: `pnpm --filter @myargus/shell harness`, then open
// http://localhost:5175/ (add `?scenario=error|one-passkey`).
// Swaps lib/supabase.ts for a fixture fake that is already signed in with a
// passkey and serves the shell schema from memory, so the real routes run
// without passkey sign-in or Supabase. `vite build` uses vite.config.ts only,
// so none of this ships. /knowledge runs on fixture
// chats (harness/knowledge-check.mjs, knowledge-live-notes-check.mjs, knowledge-screenshots.mjs).

const src = path.resolve(import.meta.dirname, 'src')
// The knowledge module's PGlite worker and embedding model are swapped for fixture fakes too
// (/knowledge, with its stores seeded by harness/knowledge-seed.ts).
const FAKES = new Map([
  [path.join(src, 'lib/supabase.ts'), path.join(src, 'harness/fakes/supabase.ts')],
  [path.join(src, 'modules/knowledge/lib/db-client.ts'), path.join(src, 'harness/fakes/knowledge-db-client.ts')],
  [path.join(src, 'modules/knowledge/lib/embed-client.ts'), path.join(src, 'harness/fakes/knowledge-embed-client.ts')],
])

function harnessFakes(): Plugin {
  return {
    name: 'shell-harness-fakes',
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
  define: {
    'import.meta.env.VITE_AGENT_ENGINE_URL': JSON.stringify(HARNESS_AGENT_ENGINE_URL),
  },
  server: { port: 5175, strictPort: true },
}))
