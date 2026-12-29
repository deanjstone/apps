import { dayToIso, isoToDay } from "./time.ts";
import type { Bill, BillLine, RawData, Tariff } from "./types.ts";

type SeedBillLine = Omit<BillLine, "start" | "end"> & { start?: string; end?: string };

/**
 * The backfilled data as one JSON file (public/seed/dataset.json), built from the invented
 * generator in scripts/seed by `pnpm seed`. Times are delta-encoded: row i starts `dt[0] + … + dt[i]` seconds after
 * `t0`, and `quarters[i]` is its length in 15 minute units (1 or 4).
 */
export interface SeedFile {
  version: 1;
  t0: number;
  dt: number[];
  quarters: number[];
  kwh: { rest: number[]; c1: number[]; c2: number[]; c3: number[] };
  bills: Array<Omit<Bill, "start" | "end" | "lines"> & { start: string; end: string; lines?: SeedBillLine[] }>;
  tariffs: Array<Omit<Tariff, "from"> & { from: string }>;
}

const decodeLine = (line: SeedBillLine): BillLine => {
  const decoded: BillLine = { kind: line.kind, kwh: line.kwh };
  if (line.start !== undefined) decoded.start = isoToDay(line.start);
  if (line.end !== undefined) decoded.end = isoToDay(line.end);
  return decoded;
};

const encodeLine = (line: BillLine): SeedBillLine => {
  const encoded: SeedBillLine = { kind: line.kind, kwh: line.kwh };
  if (line.start !== undefined) encoded.start = dayToIso(line.start);
  if (line.end !== undefined) encoded.end = dayToIso(line.end);
  return encoded;
};

export const decodeSeed = (seed: SeedFile): RawData => {
  const t: number[] = [];
  let cursor = seed.t0;
  for (const step of seed.dt) {
    cursor += step;
    t.push(cursor);
  }
  return {
    readings: { t, dur: seed.quarters.map((quarters) => quarters * 900), kwh: seed.kwh },
    bills: seed.bills.map(({ lines, start, end, ...bill }) => {
      const decoded: Bill = { ...bill, start: isoToDay(start), end: isoToDay(end) };
      if (lines !== undefined) decoded.lines = lines.map(decodeLine);
      return decoded;
    }),
    tariffs: seed.tariffs.map((tariff) => ({ ...tariff, from: isoToDay(tariff.from) })),
  };
};

export const encodeSeed = (raw: RawData): SeedFile => {
  const t0 = raw.readings.t[0] ?? 0;
  return {
    version: 1,
    t0,
    dt: raw.readings.t.map((value, index) => (index === 0 ? 0 : value - raw.readings.t[index - 1]!)),
    quarters: raw.readings.dur.map((seconds) => seconds / 900),
    kwh: raw.readings.kwh,
    bills: raw.bills.map(({ lines, start, end, ...bill }) => {
      const encoded: SeedFile["bills"][number] = { ...bill, start: dayToIso(start), end: dayToIso(end) };
      if (lines !== undefined) encoded.lines = lines.map(encodeLine);
      return encoded;
    }),
    tariffs: raw.tariffs.map((tariff) => ({ ...tariff, from: dayToIso(tariff.from) })),
  };
};
