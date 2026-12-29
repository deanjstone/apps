import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../scripts/with-deploy-values.sh", import.meta.url));
const KEYS = ["SPARKY_ACCESS_TEAM_DOMAIN", "SPARKY_ACCESS_AUD", "SPARKY_CLOUDFLARE_API_TOKEN", "SPARKY_CLOUDFLARE_ACCOUNT_ID"];
const valueOf = (key: string) => `value-of-${key.toLowerCase()}`;
const all = KEYS.map((key) => ({ key, value: valueOf(key) }));

let home: string;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "deploy-values-"));
});
afterEach(() => {
  rmSync(home, { recursive: true, force: true });
});

const run = (args: string[], entries = all) => {
  const bin = join(home, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(home, "listing.json"), JSON.stringify(entries));
  writeFileSync(join(bin, "bws"), '#!/bin/bash\n[ "$BWS_ACCESS_TOKEN" = stub-token ] || exit 1\ncat "$HOME/listing.json"\n');
  chmodSync(join(bin, "bws"), 0o755);
  const result = spawnSync("bash", [script, ...args], {
    encoding: "utf8",
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, BWS_ACCESS_TOKEN: "stub-token" },
  });
  return { status: result.status, stdout: result.stdout, output: `${result.stdout}${result.stderr}` };
};

describe("scripts/with-deploy-values.sh", () => {
  it("--check names every value and prints none", () => {
    const result = run(["--check"]);
    expect(result.status, result.output).toBe(0);
    for (const key of KEYS) expect(result.output).toContain(`${key}: set`);
    expect(result.output).not.toContain("value-of-");
  });

  it("runs nothing when a value is missing", () => {
    const result = run(["--", "echo", "ran"], all.slice(1));
    expect(result.status).toBe(1);
    expect(result.output).toContain("SPARKY_ACCESS_TEAM_DOMAIN: not set");
    expect(result.stdout).not.toContain("ran\n");
  });

  it("hands the command the values under the names it reads, without the token", () => {
    const result = run(["--", "env"]);
    expect(result.status, result.output).toBe(0);
    expect(result.stdout).toContain(`CLOUDFLARE_API_TOKEN=${valueOf("SPARKY_CLOUDFLARE_API_TOKEN")}\n`);
    expect(result.stdout).toContain(`SPARKY_ACCESS_AUD=${valueOf("SPARKY_ACCESS_AUD")}\n`);
    expect(result.stdout).not.toContain("BWS_ACCESS_TOKEN");
  });
});
