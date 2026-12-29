import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { billLinesProblem } from "../src/domain/bill-lines.ts";
import { encodeSeed } from "../src/domain/seed.ts";
import type { RawData } from "../src/domain/types.ts";
import { BILLS, TARIFFS } from "./seed/bills.ts";
import { generateReadings } from "./seed/generate.ts";
import { mergeRows } from "./seed/emporia.ts";

/**
 * Builds public/seed/dataset.json from the invented generator (scripts/seed/generate.ts) and the
 * invented bills. `--check` rebuilds in memory and fails if the committed file differs.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const output = resolve(root, "public/seed/dataset.json");

const { fifteen, hourly } = generateReadings();
const rows = mergeRows(fifteen, hourly);

const raw: RawData = {
  readings: {
    t: rows.map((row) => row.t),
    dur: rows.map((row) => row.dur),
    kwh: {
      rest: rows.map((row) => row.kwh[0]),
      c1: rows.map((row) => row.kwh[1]),
      c2: rows.map((row) => row.kwh[2]),
      c3: rows.map((row) => row.kwh[3]),
    },
  },
  bills: BILLS,
  tariffs: TARIFFS,
};
const linesProblems = BILLS.map(billLinesProblem).filter((problem): problem is string => problem !== null);
if (linesProblems.length > 0) {
  for (const problem of linesProblems) console.error(problem);
  console.error("seed: a bill's kWh lines do not add up to its total: fix scripts/seed/bills.ts.");
  process.exit(1);
}
const text = `${JSON.stringify(encodeSeed(raw))}\n`;

if (process.argv.includes("--check")) {
  if (!existsSync(output) || readFileSync(output, "utf8") !== text) {
    console.error("public/seed/dataset.json is out of date: run `pnpm seed` and commit it.");
    process.exit(1);
  }
  console.log(`seed: up to date (${rows.length} readings, ${BILLS.length} bills)`);
} else {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, text);
  console.log(`seed: wrote ${rows.length} readings, ${BILLS.length} bills, ${(text.length / 1e6).toFixed(2)} MB`);
}
