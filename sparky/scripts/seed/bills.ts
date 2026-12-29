import { isoToDay, type Day } from "../../src/domain/time.ts";
import type { Bill, BillLine, Tariff } from "../../src/domain/types.ts";
import { trueKwhBetween } from "./generate.ts";

/**
 * Invented bills and tariffs for the seed. Usage is summed from the generator, so each bill's
 * kWh is what the generated readings add up to; the amount is priced from the tariff in force,
 * less the credit given. Nothing here is a real bill or a real plan rate.
 */

/** Invented first-retailer rates, in force from 27 Jun 2025. */
export const FIRST_TARIFF: Tariff = {
  from: isoToDay("2025-06-27"),
  usagePerKwh: 0.3,
  supplyPerDay: 1,
};

/** Invented flat-rate plan, in force from the start of the second retailer's first bill. */
export const SECOND_TARIFF: Tariff = {
  from: isoToDay("2026-10-12"),
  usagePerKwh: 0.2,
  supplyPerDay: 1,
};

/** Invented time-of-use plan, in force from 8 Nov 2026: off-peak 9am–5pm Monday to Friday. */
export const SECOND_TIME_OF_USE_TARIFF: Tariff = {
  from: isoToDay("2026-11-08"),
  usagePerKwh: 0.25,
  offPeakPerKwh: 0.15,
  supplyPerDay: 1,
};

export const TARIFFS: Tariff[] = [FIRST_TARIFF, SECOND_TARIFF, SECOND_TIME_OF_USE_TARIFF];

const round2 = (value: number): number => Math.round(value * 100) / 100;

interface Period {
  id: string;
  start: string;
  end: string;
  /** Invented credit on the bill; null where no rate is on file for the period. */
  credit: number | null;
  kwhPerDayLastYear: number | null;
  source: string;
}

const PERIODS: Period[] = [
  { id: "first-2025-03-29", start: "2025-03-29", end: "2025-06-28", credit: null, kwhPerDayLastYear: 48.2, source: "invented" },
  { id: "first-2025-06-29", start: "2025-06-29", end: "2025-09-27", credit: 50, kwhPerDayLastYear: 44.6, source: "invented" },
  { id: "first-2025-09-28", start: "2025-09-28", end: "2025-12-26", credit: 50, kwhPerDayLastYear: 39.8, source: "invented" },
  { id: "first-2025-12-27", start: "2025-12-27", end: "2026-03-25", credit: 50, kwhPerDayLastYear: 42.1, source: "invented" },
  { id: "first-2026-03-26", start: "2026-03-26", end: "2026-06-25", credit: 50, kwhPerDayLastYear: 61.3, source: "invented" },
];

const priceEa = (kwh: number, days: number, credit: number): number =>
  round2(kwh * FIRST_TARIFF.usagePerKwh + days * FIRST_TARIFF.supplyPerDay - credit);

const fromPeriod = (period: Period): Bill => {
  const start = isoToDay(period.start);
  const end = isoToDay(period.end);
  const days = end - start + 1;
  const kwh = trueKwhBetween(start, end);
  const credit = period.credit ?? 0;
  const amountDue = priceEa(kwh, days, credit);
  return {
    id: period.id,
    start,
    end,
    amountDue,
    kwh,
    kwhPerDayLastYear: period.kwhPerDayLastYear,
    costPerDay: round2(amountDue / days),
    credits: period.credit === null ? null : credit,
    creditsSource: period.credit === null ? null : "derived",
    source: period.source,
  };
};

const billed = (id: string, first: Day, last: Day, credit: number, tariff: Tariff, source: string): Bill => {
  const days = last - first + 1;
  const kwh = trueKwhBetween(first, last);
  const amountDue = round2(kwh * tariff.usagePerKwh + days * tariff.supplyPerDay - credit);
  return {
    id,
    start: first,
    end: last,
    amountDue,
    kwh,
    kwhPerDayLastYear: null,
    costPerDay: round2(amountDue / days),
    credits: credit,
    creditsSource: "bill",
    source,
  };
};

/**
 * The invented second-retailer bill that spans the plan change: general kWh until 7 Nov, then peak and
 * off-peak from 8 Nov. Peak takes 60% of the time-of-use kWh; off-peak takes the rest of the total,
 * so the three lines add up to the bill's kWh within the rounding allowed.
 */
const secondRetailerLines = (kwh: number): BillLine[] => {
  const generalStart = isoToDay("2026-10-12");
  const generalEnd = isoToDay("2026-11-07");
  const touStart = isoToDay("2026-11-08");
  const touEnd = isoToDay("2026-11-10");
  const general = round2(trueKwhBetween(generalStart, generalEnd));
  const peak = round2(trueKwhBetween(touStart, touEnd) * 0.6);
  const offPeak = round2(kwh - general - peak);
  return [
    { kind: "general", kwh: general, start: generalStart, end: generalEnd },
    { kind: "peak", kwh: peak, start: touStart, end: touEnd },
    { kind: "off-peak", kwh: offPeak, start: touStart, end: touEnd },
  ];
};

const origin = billed("second-2026-10-12", isoToDay("2026-10-12"), isoToDay("2026-11-10"), 20, SECOND_TARIFF, "invented bill");

export const BILLS: Bill[] = [
  ...PERIODS.map(fromPeriod),
  billed("first-2026-06-26", isoToDay("2026-06-26"), isoToDay("2026-09-25"), 40, FIRST_TARIFF, "invented bill"),
  billed("first-2026-09-26", isoToDay("2026-09-26"), isoToDay("2026-10-11"), 10, FIRST_TARIFF, "invented final bill"),
  { ...origin, cycleMonths: 1, lines: secondRetailerLines(origin.kwh!) },
];
