import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";

// email/9: a correspondent's address must never leave the app for an avatar service.
// EmailAvatar renders initials only; no source file may name unavatar.io or build an
// avatar image URL from an address.
const srcRoot = fileURLToPath(new URL("../src", import.meta.url));

const sourceFiles = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : [path];
  });

test("no source file references unavatar.io", () => {
  const offenders = sourceFiles(srcRoot).filter((path) => /unavatar/i.test(readFileSync(path, "utf8")));
  assert.deepEqual(offenders, []);
});

test("EmailAvatar renders no remote image, only initials", () => {
  const source = readFileSync(join(srcRoot, "web/components/EmailAvatar.tsx"), "utf8");
  assert.doesNotMatch(source, /<img\b/);
  assert.doesNotMatch(source, /https?:\/\//);
});
