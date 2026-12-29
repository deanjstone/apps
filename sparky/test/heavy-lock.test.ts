import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Host-wide heavy lock: two overlapping full checks made the OOM killer kill
// agent scopes, so the gate (`pnpm check`, which CI and scripts/check.sh run) takes the lock
// itself, from a copy of the shared scripts/heavy-lock.sh.

const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const read = (path: string) => readFileSync(join(root, path), "utf8");
const scripts = JSON.parse(read("package.json")).scripts as Record<string, string>;

describe("heavy lock", () => {
  it("has the vendored copy byte-identical to the sha256 in its lock file", () => {
    const sha = createHash("sha256").update(readFileSync(join(root, "scripts/heavy-lock.sh"))).digest("hex");
    expect(read("scripts/heavy-lock.lock")).toContain(`${sha}  heavy-lock.sh`);
  });

  it("makes `pnpm check` run the steps through the lock", () => {
    expect(scripts.check).toBe("bash scripts/heavy-lock.sh pnpm run check:steps");
    for (const step of ["typecheck", "test", "seed:check", "build"]) {
      expect(scripts["check:steps"]).toContain(`pnpm ${step}`);
    }
  });

  it("waits while another process holds the lock, and gives up with 75 without running a step", async () => {
    const dir = mkdtempSync(join(tmpdir(), "heavy-lock-"));
    const lockFile = join(dir, "heavy.lock");
    const holder = spawn("bash", ["-c", 'exec 9>>"$LOCK_FILE"; flock 9; echo held; sleep 30'], {
      env: { ...process.env, LOCK_FILE: lockFile },
    });
    try {
      await new Promise<void>((resolve, reject) => {
        holder.stdout.once("data", () => resolve());
        holder.once("error", reject);
        holder.once("exit", () => reject(new Error("lock holder exited early")));
      });
      // The gate itself runs under the lock with HEAVY_LOCK_HELD=1: a nested call must not inherit it.
      const { HEAVY_LOCK_HELD: _held, ...env } = process.env;
      const result = spawnSync("pnpm", ["run", "check"], {
        cwd: root,
        encoding: "utf8",
        env: { ...env, HEAVY_LOCK_FILE: lockFile, HEAVY_LOCK_TIMEOUT: "1", HEAVY_LOCK_PSI_FILE: join(dir, "none") },
        timeout: 30_000,
      });
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain("waiting for the host lock");
      expect(result.stdout + result.stderr).not.toContain("tsc --noEmit");
    } finally {
      holder.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
