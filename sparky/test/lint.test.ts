import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Oxlint is the only lint tool in every repo. The anti-slop rules are vendored
// from myargus, the reference setup; this guards the wiring and that the vendored files did not
// drift from the copy there.

const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const read = (path: string) => readFileSync(join(root, path), "utf8");
const pkg = JSON.parse(read("package.json")) as {
  scripts: Record<string, string>;
  devDependencies: Record<string, string>;
};

// git blob SHAs of tools/oxlint/anti-slop/* in myargus, from upstream dmmulroy/anti-slop@13909c9.
const vendoredBlobs: Record<string, string> = {
  "LICENSE": "69239ead1ed4a05db45c0da08d1b8f64c0a76ee4",
  "index.ts": "9537992e3f24c53d20114737245310cd6378b38e",
  "rules/no-chained-type-assertions.ts": "0d118527804cfd00fe377af13293f3d2071492bf",
  "rules/no-conditional-empty-object-spread.ts": "ae7248d36e54851b67ad1f5d78813bf09ac3dd6a",
  "rules/no-module-mocking.ts": "2d60d48c998cbedfb84f3a09daec6ca52e3e6de5",
  "rules/no-widen-then-assert.ts": "c5e07f7fc55a8ebc1c19db58625552822beb0c1e",
  "shared/scope.ts": "602414abaa2ac38d778f52b452d3a7f7fad81fa3",
};

describe("lint wiring", () => {
  it("pins oxlint, its plugin API and the type-aware backend like the other repos", () => {
    expect(pkg.devDependencies["oxlint"]).toBe("1.78.0");
    expect(pkg.devDependencies["@oxlint/plugins"]).toBe("1.78.0");
    expect(pkg.devDependencies["oxlint-tsgolint"]).toBe("7.0.2004");
  });

  it("has a type-aware lint script that the local check and CI run", () => {
    expect(pkg.scripts["lint"]).toBe("oxlint --type-aware .");
    expect(pkg.scripts["check:steps"]).toContain("pnpm lint");
    expect(pkg.scripts["check"]).toContain("check:steps");
  });

  it("vendors the anti-slop files byte-identical to myargus", () => {
    for (const [file, blob] of Object.entries(vendoredBlobs)) {
      const content = readFileSync(join(root, "tools/oxlint/anti-slop", file));
      const sha = spawnSync("git", ["hash-object", "--stdin"], { input: content, encoding: "utf8" }).stdout.trim();
      expect({ file, sha }).toEqual({ file, sha: blob });
    }
  });

  it("sets the four anti-slop rules, module mocking only in tests", () => {
    const config = read("oxlint.config.ts");
    for (const rule of ["no-chained-type-assertions", "no-widen-then-assert", "no-conditional-empty-object-spread"]) {
      expect(config).toContain(`"anti-slop/${rule}": "error"`);
    }
    expect(config).toContain(`"anti-slop/no-module-mocking": "warn"`);
    expect(config).toContain("tools/oxlint/anti-slop/**");
  });

  it("flags a chained type assertion", () => {
    const dir = mkdtempSync(join(tmpdir(), "sparky-lint-"));
    try {
      const file = join(dir, "bad.ts");
      writeFileSync(file, "export const value = (JSON.parse('1') as unknown) as string;\n");
      const result = spawnSync(join(root, "node_modules/.bin/oxlint"), ["-c", join(root, "oxlint.config.ts"), file], {
        cwd: root,
        encoding: "utf8",
      });
      expect(result.status).not.toBe(0);
      expect(result.stdout).toContain("no-chained-type-assertions");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
