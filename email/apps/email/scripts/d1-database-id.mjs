import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The id of the database the DB binding names, from the parsed `wrangler d1 list --json`. */
export function findD1DatabaseId(listed, config) {
  if (!Array.isArray(listed) || !listed.every(database => typeof database?.name === "string" && typeof database?.uuid === "string")) {
    throw new Error("Unexpected D1 database list; refusing to pick a database.");
  }
  const name = (config.d1_databases ?? []).find(binding => binding.binding === "DB")?.database_name;
  if (!name) throw new Error("The config has no D1 binding named DB with a database_name.");
  const matches = listed.filter(database => database.name === name);
  if (matches.length === 0) throw new Error(`No D1 database named "${name}" in this account.`);
  if (matches.length > 1) throw new Error(`More than one D1 database named "${name}"; refusing to pick one.`);
  return matches[0].uuid;
}

// Used by the deploy workflow: `node scripts/d1-database-id.mjs <d1-list.json> <wrangler.json>`
// prints the id, so the deploy step can pin it without D1 permission.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length !== 4) throw new Error("Usage: d1-database-id.mjs <d1-list.json> <wrangler.json>");
    const [listPath, configPath] = process.argv.slice(2);
    console.log(findD1DatabaseId(JSON.parse(readFileSync(listPath, "utf8")), JSON.parse(readFileSync(configPath, "utf8"))));
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Could not resolve the D1 database id.");
    process.exitCode = 1;
  }
}
