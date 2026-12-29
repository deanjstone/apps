import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stripInventedSeed } from "../scripts/strip-invented-seed.ts";
import config from "../vite.config.ts";

describe("the production build", () => {
  it("removes the invented dataset from the output", () => {
    const out = mkdtempSync(join(tmpdir(), "dist-"));
    mkdirSync(join(out, "seed"));
    writeFileSync(join(out, "seed", "dataset.json"), "{}");
    writeFileSync(join(out, "index.html"), "");
    stripInventedSeed().writeBundle({ dir: out });
    expect(existsSync(join(out, "seed"))).toBe(false);
    expect(existsSync(join(out, "index.html"))).toBe(true);
    rmSync(out, { recursive: true, force: true });
  });

  it("is wired into the build only, so dev keeps the invented seed", () => {
    expect(JSON.stringify(config.plugins)).toContain("strip-invented-seed");
    expect(stripInventedSeed().apply).toBe("build");
  });
});
