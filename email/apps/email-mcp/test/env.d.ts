import type { D1Migration } from "cloudflare:test";

// TEST_MIGRATIONS is a test-only binding injected by vitest.config.ts (not a
// wrangler.jsonc binding, so it isn't in the generated worker-configuration.d.ts).
declare global {
  namespace Cloudflare {
    interface Env {
      TEST_MIGRATIONS: D1Migration[];
    }
  }
}
