import { rmSync } from "node:fs";
import { join } from "node:path";

/**
 * The invented dataset in public/seed is for development and CI. A build must never carry it:
 * in production the Worker serves the real one from R2, or says there is none.
 */
export const stripInventedSeed = () => ({
  name: "strip-invented-seed",
  apply: "build" as const,
  writeBundle: (options: { dir?: string }): void => {
    if (!options.dir) throw new Error("strip-invented-seed: the build has no output directory");
    rmSync(join(options.dir, "seed"), { recursive: true, force: true });
  },
});
