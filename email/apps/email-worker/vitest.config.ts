import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrationsPath = path.join(__dirname, "migrations");
      const migrations = await readD1Migrations(migrationsPath);

      return {
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // Test-only binding so the setup file below can apply these
          // migrations before each test file runs against real (simulated)
          // D1 storage.
          bindings: { TEST_MIGRATIONS: migrations, FORWARD_ADDRESS: "owner@example.com" },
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
