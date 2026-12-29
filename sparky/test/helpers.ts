import { dayStart, isoToDay, type Day } from "../src/domain/time.ts";
import type { Bill, RawData, Readings, Tariff } from "../src/domain/types.ts";

export const SHARES = { rest: 0.5, c1: 0.25, c2: 0.15, c3: 0.1 } as const;

/**
 * Hourly readings for `days` consecutive days from `firstDay`. Every day sums to exactly
 * `perDayKwh`, and consecutive hours differ, so no flat run is ever mistaken for a gap.
 * Days listed in `flatDays` are written as one repeated value instead (a monitor gap).
 */
export const hourlyReadings = (
  firstDay: Day,
  days: number,
  perDayKwh: number,
  flatDays: Day[] = [],
): Readings => {
  const readings: Readings = { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } };
  const base = perDayKwh / 24;
  const wobble = base * 0.2;
  for (let day = firstDay; day < firstDay + days; day += 1) {
    const flat = flatDays.includes(day);
    const start = dayStart(day);
    for (let hour = 0; hour < 24; hour += 1) {
      const value = flat ? 0.0134 : base + (hour % 2 === 0 ? wobble : -wobble);
      readings.t.push(start + hour * 3600);
      readings.dur.push(3600);
      readings.kwh.rest.push(value * SHARES.rest);
      readings.kwh.c1.push(value * SHARES.c1);
      readings.kwh.c2.push(value * SHARES.c2);
      readings.kwh.c3.push(value * SHARES.c3);
    }
  }
  return readings;
};

export const makeBill = (overrides: Partial<Bill> & Pick<Bill, "start" | "end" | "kwh" | "amountDue">): Bill => ({
  id: `bill-${overrides.start}`,
  kwhPerDayLastYear: null,
  costPerDay: 0,
  credits: null,
  creditsSource: null,
  source: "test",
  ...overrides,
});

export const TARIFF: Tariff = { from: isoToDay("2025-07-30"), usagePerKwh: 0.33, supplyPerDay: 1 };

export const rawData = (readings: Readings, bills: Bill[], tariffs: Tariff[] = [TARIFF]): RawData => ({
  readings,
  bills,
  tariffs,
});
