import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    environment: "node",
    // These cases spawn git and bash; a loaded self-hosted runner overruns the 5s default.
    testTimeout: 30_000,
  },
});
