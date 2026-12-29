import { defineConfig } from "oxlint";

export default defineConfig({
  categories: { correctness: "off" },
  // links.ts and links-core.ts are vendored from the frontend registry (shadcn add links); a local
  // lint fix would drift from the registry copy, so the fix belongs upstream.
  ignorePatterns: [
    ".claude/**",
    "**/node_modules/**",
    "**/dist/**",
    "tools/oxlint/anti-slop/**",
    "apps/*/src/lib/links.ts",
    "apps/*/src/lib/links-core.ts",
    "workers/*/src/lib/links.ts",
    "workers/*/src/lib/links-core.ts",
  ],
  jsPlugins: [{ name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" }],
  rules: {
    "typescript/no-floating-promises": "error",
    "anti-slop/no-chained-type-assertions": "error",
    "anti-slop/no-widen-then-assert": "error",
    "anti-slop/no-conditional-empty-object-spread": "error",
    "anti-slop/no-reflect-apply": "error",
    "anti-slop/no-reflect-get": "error",
    "anti-slop/no-unknown-type-aliases": "error",
    "anti-slop/no-reduce-accumulator-copy": "error",
    "anti-slop/no-object-parameters": "warn",
  },
  overrides: [
    {
      files: ["**/*.test.{ts,tsx}", "**/test/**", "**/harness/**"],
      rules: { "anti-slop/no-module-mocking": "warn" },
    },
  ],
});
