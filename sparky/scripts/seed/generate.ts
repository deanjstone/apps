import { dayStart, isoToDay, type Day } from "../../src/domain/time.ts";
import { type Row, type RowKwh } from "./emporia.ts";

/**
 * A deterministic generator for invented household usage. The seed and its tests read this
 * output, never real meter data. Each day has a seasonal total with a fixed weekday/weekend
 * shape and hash-based noise, so the same code always gives the same readings.
 *
 * Like the monitor it stands in for, the first year is hourly rows and later days are quarter
 * hour rows, with the Feb–Apr 2026 outage written as one repeated value.
 */

export const FIRST_DAY = isoToDay("2024-10-06");
export const LAST_DAY = isoToDay("2026-11-13");
/** Days before this are hourly rows; from this day on, quarter-hour rows. */
export const QUARTER_HOUR_FROM = isoToDay("2025-10-08");
export const OUTAGE = { first: isoToDay("2026-02-07"), last: isoToDay("2026-04-11") } as const;

/** The repeated value an outage shows, in kWh per quarter hour, per channel. */
const OUTAGE_ROW: RowKwh = [0.0301, 0.0121, 0.0079, 0.0049];

/** Share of the household load on each channel: rest of house, then Circuits 1 to 3. */
const SHARES = [0.5, 0.25, 0.15, 0.1] as const;

const HOUR_WEIGHTS = Array.from({ length: 24 }, (_, hour) =>
  0.7 + 0.5 * Math.exp(-((hour - 19) ** 2) / 8) + 0.3 * Math.exp(-((hour - 7) ** 2) / 4),
);
const WEIGHT_SUM = HOUR_WEIGHTS.reduce((sum, weight) => sum + weight, 0);

/** UTC+10 midnight at the start of a day, as the monitor stamps it. */
const exportMidnight = (day: Day): number => day * 86400 - 10 * 3600;

/** A unit-interval value from an integer key (mulberry32 step). Same key, same value. */
const unit = (key: number): number => {
  let state = (key + 0x6d2b79f5) | 0;
  state = Math.imul(state ^ (state >>> 15), state | 1);
  state ^= state + Math.imul(state ^ (state >>> 7), state | 61);
  return ((state ^ (state >>> 14)) >>> 0) / 4294967296;
};

const roundKwh = (value: number): number => Math.round(value * 1e5) / 1e5;

/** Invented household total for a day, in kWh. */
export const dayKwh = (day: Day): number => {
  const seasonal = 1 + 0.06 * Math.cos((2 * Math.PI * (day - isoToDay("2025-06-10"))) / 365.25);
  const weekday = new Date(day * 86400000).getUTCDay();
  const weekend = weekday === 0 || weekday === 6 ? 1.08 : 1;
  return 30 * seasonal * weekend * (0.88 + 0.24 * unit(day * 31 + 5));
};

const hourKwh = (day: Day, hour: number): number =>
  (dayKwh(day) * HOUR_WEIGHTS[hour]!) / WEIGHT_SUM * (0.95 + 0.1 * unit(day * 24 + hour + 1000));

const splitChannels = (kwh: number, noiseKey: number): RowKwh =>
  SHARES.map((share, channel) => roundKwh(kwh * share * (0.98 + 0.04 * unit(noiseKey * 4 + channel)))) as RowKwh;

/**
 * The true readings for one day, before any outage is written over them. Bills are priced
 * from these, so a bill's total is the sum of what the generator produced for its period.
 */
export const trueRowsForDay = (day: Day): Row[] => {
  const rows: Row[] = [];
  for (let hour = 0; hour < 24; hour += 1) {
    const start = exportMidnight(day) + hour * 3600;
    const kwh = hourKwh(day, hour);
    if (day < QUARTER_HOUR_FROM) {
      rows.push({ t: start, dur: 3600, kwh: splitChannels(kwh, day * 24 + hour) });
      continue;
    }
    for (let quarter = 0; quarter < 4; quarter += 1) {
      const noiseKey = (day * 24 + hour) * 4 + quarter;
      rows.push({ t: start + quarter * 900, dur: 900, kwh: splitChannels(kwh / 4, noiseKey) });
    }
  }
  return rows;
};

/** True kWh summed over an inclusive range of Sydney days (bills are priced on this). */
export const trueKwhBetween = (first: Day, last: Day): number => {
  let total = 0;
  for (let day = first; day <= last; day += 1) {
    for (const row of trueRowsForDay(day)) total += row.kwh.reduce((sum, value) => sum + value, 0);
  }
  return roundKwh(total);
};

/** Readings stop at the start of the day after LAST_DAY, UTC+10 time. */
const dataEnd = dayStart(LAST_DAY + 1);

const inOutage = (row: Row): boolean => {
  const start = dayStart(OUTAGE.first);
  const end = dayStart(OUTAGE.last + 1);
  return row.t >= start && row.t < end;
};

/**
 * What the monitor would export: hourly rows before QUARTER_HOUR_FROM and quarter-hour rows
 * after it, with the outage days written as one repeated value.
 */
export const generateReadings = (): { fifteen: Row[]; hourly: Row[] } => {
  const fifteen: Row[] = [];
  const hourly: Row[] = [];
  for (let day = FIRST_DAY; day <= LAST_DAY; day += 1) {
    for (const row of trueRowsForDay(day)) {
      if (row.t >= dataEnd) continue;
      const written = inOutage(row) ? { ...row, kwh: OUTAGE_ROW } : row;
      (row.dur === 3600 ? hourly : fifteen).push(written);
    }
  }
  return { fifteen, hourly };
};
