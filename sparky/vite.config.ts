import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { stripInventedSeed } from "./scripts/strip-invented-seed.ts";

export default defineConfig({
  plugins: [react(), tailwindcss(), stripInventedSeed()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
    },
  },
  test: {
    include: ["test/**/*.test.ts", "test/**/*.test.tsx", "worker/**/*.test.ts"],
    environment: "node",
  },
});
