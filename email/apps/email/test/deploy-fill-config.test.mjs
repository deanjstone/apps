import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { deployWithVapid } from "../scripts/deploy.mjs";

// wrangler.jsonc holds `${NAME}` placeholders for the forwarding address and the Access
// audience and team domain, never the values. The Vite build copies them into the generated config;
// the deploy fills them from the environment (rendered from Secrets Manager) into a copy beside it,
// deploys that copy, and removes it. A literal placeholder must never reach Cloudflare.
const generated = {
  name: "argus-email",
  main: "index.js",
  compatibility_date: "2026-08-01",
  vars: {
    FORWARD_ADDRESS: "${FORWARD_ADDRESS}",
    WEB_ACCESS_TEAM_DOMAIN: "${WEB_ACCESS_TEAM_DOMAIN}",
    WEB_ACCESS_AUD: "${WEB_ACCESS_AUD}",
    AI_GATEWAY_ID: "public-value",
  },
  d1_databases: [{ binding: "DB", database_name: "argus-email", migrations_dir: "../../migrations" }],
};
const values = {
  FORWARD_ADDRESS: "owner@example.com",
  WEB_ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com",
  WEB_ACCESS_AUD: "a".repeat(64),
};
const existingSecrets = [{ name: "VAPID_PUBLIC_KEY" }, { name: "VAPID_PRIVATE_JWK" }, { name: "VAPID_SUBJECT" }];

async function workspace(contents = generated) {
  const directory = await mkdtemp(join(tmpdir(), "argus-email-fill-"));
  const outputDirectory = join(directory, "dist", "argus_email");
  await mkdir(outputDirectory, { recursive: true });
  const configPath = join(outputDirectory, "wrangler.json");
  await writeFile(configPath, JSON.stringify(contents));
  return { directory, outputDirectory, configPath };
}

function deployFixture(configPath) {
  const calls = [];
  let deployedConfig;
  const run = (args) => {
    calls.push(args);
    if (args[0] === "secret") return { status: 0, stdout: JSON.stringify(existingSecrets), stderr: "" };
    assert.equal(args[0], "deploy");
    const used = args[args.indexOf("--config") + 1];
    deployedConfig = { path: used, contents: JSON.parse(readFileSync(used, "utf8")) };
    return { status: 0 };
  };
  return { calls, run, get deployedConfig() { return deployedConfig; } };
}

test("the deploy fills the placeholders into a copy beside the generated config and removes it", async () => {
  const { directory, outputDirectory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath);
    await deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: values, log: () => {} });
    assert.equal(f.deployedConfig.path, join(outputDirectory, "wrangler.pinned.json"));
    assert.deepEqual(f.deployedConfig.contents.vars, { ...values, AI_GATEWAY_ID: "public-value" });
    assert.equal(existsSync(f.deployedConfig.path), false, "the filled copy is removed");
    assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), generated, "the generated config is untouched");
    const secretCall = f.calls.find((call) => call[0] === "secret");
    assert.equal(secretCall[secretCall.indexOf("--config") + 1], configPath, "only the deploy uses the filled copy");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a missing value stops the deploy before any Wrangler call and names the variable, not a value", async () => {
  const { directory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath);
    const { WEB_ACCESS_AUD: _omitted, ...incomplete } = values;
    await assert.rejects(
      deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: incomplete, log: () => {} }),
      (error) => /WEB_ACCESS_AUD/.test(error.message) && !error.message.includes(values.FORWARD_ADDRESS),
    );
    assert.equal(f.calls.length, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the filled copy also carries the pinned D1 database id", async () => {
  const { directory, configPath } = await workspace();
  try {
    const f = deployFixture(configPath);
    const pinnedD1Id = "00000000-0000-4000-8000-000000000001";
    await deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: { ...values, D1_DATABASE_ID: pinnedD1Id }, log: () => {} });
    assert.equal(f.deployedConfig.contents.d1_databases[0].database_id, pinnedD1Id);
    assert.equal(f.deployedConfig.contents.vars.FORWARD_ADDRESS, values.FORWARD_ADDRESS);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("the filled copy is removed when the deploy fails", async () => {
  const { directory, outputDirectory, configPath } = await workspace();
  try {
    const run = (args) => (args[0] === "secret" ? { status: 0, stdout: JSON.stringify(existingSecrets), stderr: "" } : { status: 1 });
    await assert.rejects(
      deployWithVapid({ config: { name: "argus-email", configPath }, run, env: values, log: () => {} }),
      /Worker deployment failed/,
    );
    assert.equal(existsSync(join(outputDirectory, "wrangler.pinned.json")), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a config with no placeholder deploys as generated", async () => {
  const plain = { ...generated, vars: { AI_GATEWAY_ID: "public-value" } };
  const { directory, configPath } = await workspace(plain);
  try {
    const f = deployFixture(configPath);
    await deployWithVapid({ config: { name: "argus-email", configPath }, run: f.run, env: {}, log: () => {} });
    assert.equal(f.deployedConfig.path, configPath);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
