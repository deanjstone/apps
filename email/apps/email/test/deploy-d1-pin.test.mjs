import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { unstable_readConfig } from "wrangler";
import { deployWithVapid, pinD1Database } from "../scripts/deploy.mjs";

// the deploy token cannot read D1, and Wrangler looks the database up by name
// when the binding has no `database_id`. The workflow resolves the id with the D1 token
// and hands it to the deploy as D1_DATABASE_ID; the deploy pins it into a copy of the
// generated config so the deploy token never touches D1.
const pinnedD1Id = "00000000-0000-4000-8000-000000000001";
const generated = {
  name: "argus-email",
  main: "index.js",
  compatibility_date: "2026-08-01",
  d1_databases: [{ binding: "DB", database_name: "argus-email", migrations_dir: "../../migrations" }],
  kv_namespaces: [{ binding: "OAUTH_KV" }],
};

async function workspace(contents = generated) {
  const directory = await mkdtemp(join(tmpdir(), "argus-email-d1-pin-"));
  const outputDirectory = join(directory, "dist", "argus_email");
  await mkdir(outputDirectory, { recursive: true });
  const configPath = join(outputDirectory, "wrangler.json");
  await writeFile(configPath, JSON.stringify(contents));
  return { directory, outputDirectory, configPath };
}

test("pinD1Database sets the database id and leaves every other field alone", () => {
  const pinned = pinD1Database(generated, pinnedD1Id);
  assert.deepEqual(pinned.d1_databases, [{ ...generated.d1_databases[0], database_id: pinnedD1Id }]);
  assert.deepEqual({ ...pinned, d1_databases: undefined }, { ...generated, d1_databases: undefined });
  assert.equal(generated.d1_databases[0].database_id, undefined, "the input config is not mutated");
});

test("pinD1Database refuses a value that is not a database UUID", () => {
  for (const bad of ["", "argus-email", "00000000-0000-4000-8000", "00000000-0000-4000-8000-000000000001\n--x"]) {
    assert.throws(() => pinD1Database(generated, bad), /D1_DATABASE_ID must be a database UUID/);
  }
});

test("pinD1Database refuses a config with no DB binding rather than ignoring the id", () => {
  assert.throws(() => pinD1Database({ ...generated, d1_databases: [] }, pinnedD1Id), /no D1 binding/);
  assert.throws(() => pinD1Database({ name: "x" }, pinnedD1Id), /no D1 binding/);
});

test("pinD1Database refuses to overwrite a different id already in the config", () => {
  const otherD1Id = "11111111-1111-4111-8111-111111111111";
  const other = { ...generated, d1_databases: [{ ...generated.d1_databases[0], database_id: otherD1Id }] };
  assert.throws(() => pinD1Database(other, pinnedD1Id), /differs from the database the config already pins/);
  assert.doesNotThrow(() => pinD1Database({ ...generated, d1_databases: [{ ...generated.d1_databases[0], database_id: pinnedD1Id }] }, pinnedD1Id));
});

test("Wrangler reads the pinned config back with the id on the DB binding", async () => {
  const { directory, outputDirectory } = await workspace();
  try {
    const path = join(outputDirectory, "wrangler.pinned.json");
    await writeFile(path, JSON.stringify(pinD1Database(generated, pinnedD1Id)));
    const read = unstable_readConfig({ config: path });
    assert.equal(read.d1_databases[0].database_id, pinnedD1Id);
    assert.equal(read.d1_databases[0].database_name, "argus-email");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

const readFileSyncJson = path => JSON.parse(readFileSync(path, "utf8"));

function deployFixture(configPath, { deployStatus = 0 } = {}) {
  const calls = [];
  let pinnedContents;
  const run = (args, options) => {
    calls.push(args);
    if (args[0] === "secret") return { status: 0, stdout: JSON.stringify([{ name: "VAPID_PUBLIC_KEY" }, { name: "VAPID_PRIVATE_JWK" }, { name: "VAPID_SUBJECT" }]), stderr: "" };
    assert.equal(args[0], "deploy");
    const used = args[args.indexOf("--config") + 1];
    if (used !== configPath) pinnedContents = readFileSyncJson(used);
    return { status: deployStatus };
  };
  return { calls, run, get pinnedContents() { return pinnedContents; } };
}

test("with D1_DATABASE_ID the deploy runs against a pinned copy beside the generated config, then removes it", async () => {
  const { directory, outputDirectory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath);
    await deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: { D1_DATABASE_ID: pinnedD1Id }, log: () => {} });
    const deployCall = f.calls.find(call => call[0] === "deploy");
    const used = deployCall[deployCall.indexOf("--config") + 1];
    assert.equal(used, join(outputDirectory, "wrangler.pinned.json"), "same directory, so relative paths in the config still resolve");
    assert.equal(f.pinnedContents.d1_databases[0].database_id, pinnedD1Id);
    assert.equal(existsSync(used), false, "the pinned copy is removed");
    assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), generated, "the generated config is untouched");
    const secretCall = f.calls.find(call => call[0] === "secret");
    assert.equal(secretCall[secretCall.indexOf("--config") + 1], configPath, "only the deploy uses the pinned copy");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the pinned copy is removed when the deploy fails", async () => {
  const { directory, outputDirectory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath, { deployStatus: 1 });
    await assert.rejects(
      deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: { D1_DATABASE_ID: pinnedD1Id }, log: () => {} }),
      /Worker deployment failed/,
    );
    assert.equal(existsSync(join(outputDirectory, "wrangler.pinned.json")), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("without D1_DATABASE_ID the deploy uses the generated config as before", async () => {
  const { directory, outputDirectory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath);
    await deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: {}, log: () => {} });
    const deployCall = f.calls.find(call => call[0] === "deploy");
    assert.equal(deployCall[deployCall.indexOf("--config") + 1], configPath);
    assert.equal(existsSync(join(outputDirectory, "wrangler.pinned.json")), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("an invalid D1_DATABASE_ID stops the deploy before any Wrangler call", async () => {
  const { directory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath);
    await assert.rejects(
      deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: { D1_DATABASE_ID: "not-a-uuid" }, log: () => {} }),
      /D1_DATABASE_ID must be a database UUID/,
    );
    assert.equal(f.calls.length, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
