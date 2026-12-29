#!/usr/bin/env node
// Fill the `${NAME}` placeholders of a Worker config from the environment (the secrets
// standard): the repo's configs name a private value (the forwarding address, the Access audience, a
// D1 database id) and never hold it. The deploy renders the values from Bitwarden Secrets Manager into
// its environment, and this turns a config with placeholders into the one wrangler deploys.
//
//   node scripts/fill-config.mjs <input config> <output config>
//
// Fails closed: a placeholder whose variable is unset or empty stops the run, names the variable
// (never a value) and writes nothing, so a literal `${NAME}` is never deployed. The output holds
// private values: it is written with mode 600 and the caller removes it after the deploy.
import { writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PLACEHOLDER = /\$\{([A-Z][A-Z0-9_]*)\}/g;

/** The placeholder names in a config, once each, in order of first appearance. */
export function placeholderNames(text) {
  return [...new Set([...text.matchAll(PLACEHOLDER)].map((match) => match[1]))];
}

/**
 * Replaces each placeholder with its environment value, escaped for the JSON string it sits in.
 * One pass, so a value that happens to contain a placeholder is not filled again.
 */
export function fillConfig(text, env) {
  const missing = placeholderNames(text).filter((name) => !env[name]);
  if (missing.length > 0) {
    throw new Error(`no value for ${missing.join(", ")}: render them from Secrets Manager first (see .env.example)`);
  }
  return text.replace(PLACEHOLDER, (_whole, name) => JSON.stringify(env[name]).slice(1, -1));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, output, ...extra] = process.argv.slice(2);
  if (!input || !output || extra.length > 0) {
    console.error("usage: node scripts/fill-config.mjs <input config> <output config>");
    process.exit(2);
  }
  try {
    writeFileSync(output, fillConfig(readFileSync(input, "utf8"), process.env), { mode: 0o600 });
  } catch (error) {
    console.error(`fill-config: ${error instanceof Error ? error.message : "failed"}`);
    process.exit(1);
  }
}
