import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      // email-worker owns the shared D1 schema; read its migrations directly
      // rather than keeping a hand-synced copy here.
      const migrationsPath = path.join(__dirname, "../email-worker/migrations");
      const migrations = await readD1Migrations(migrationsPath);

      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          bindings: { TEST_MIGRATIONS: migrations },
        },
      };
    }),
  ],
  test: {
    setupFiles: ["./test/apply-migrations.ts"],
    // vitest's 5000ms default only holds on an idle box: miniflare startup
    // under self-hosted runner contention pushed email-mcp's FTS5 test to
    // 7.2s, the same failure hit in private-repo.
    // The budget covers startup under load; a genuine hang still fails.
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
