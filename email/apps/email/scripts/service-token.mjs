#!/usr/bin/env node
// Mint an MCP service token for a headless agent.
//
//   node scripts/service-token.mjs <name> <scopes> 2>entry.json
//
// stdout carries only the token, so it can be piped straight into Bitwarden;
// stderr carries the `MCP_SERVICE_TOKENS` entry, which holds only the hash.
import { createHash, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PREFIX = "aest_";
const SCOPES = ["inbox.read", "inbox.send"];
const NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/;

export function mintServiceToken(name, scopes) {
  if (!NAME_PATTERN.test(name)) {
    throw new Error("Token name must be lowercase letters, digits and hyphens");
  }
  const unknown = scopes.filter((scope) => !SCOPES.includes(scope));
  if (unknown.length > 0 || scopes.length === 0) {
    throw new Error(`Unknown scope; choose from ${SCOPES.join(", ")}`);
  }
  const token = `${PREFIX}${randomBytes(32).toString("base64url")}`;
  const sha256 = createHash("sha256").update(token).digest("hex");
  return { token, entry: { name, sha256, scopes: [...new Set(scopes)] } };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [name, scopeList] = process.argv.slice(2);
  if (!name || !scopeList) {
    console.error("Usage: node scripts/service-token.mjs <name> <inbox.read[,inbox.send]>");
    process.exit(2);
  }
  try {
    const { token, entry } = mintServiceToken(name, scopeList.split(","));
    process.stderr.write(`${JSON.stringify(entry)}\n`);
    process.stdout.write(token);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
