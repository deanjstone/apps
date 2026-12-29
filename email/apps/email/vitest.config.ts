import { defineConfig } from "vitest/config";

// The vendored suites run in Node, not the workers pool: they exercise route
// handlers and SQL against fakes and node:sqlite, and need no workerd.
export default defineConfig({
  test: {
    include: ["test/**/*.test.mjs"],
    environment: "node",
    restoreMocks: true,
    // Inlined so a test's vi.mock("cloudflare:workers") reaches the provider's
    // own import; Node's loader cannot resolve the cloudflare: scheme.
    server: { deps: { inline: ["@cloudflare/workers-oauth-provider"] } },
  },
});
