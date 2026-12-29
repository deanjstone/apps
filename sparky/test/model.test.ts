import { describe, expect, it } from "vitest";
import {
  buildModel,
  dayCost,
  dayKwh,
  periodCost,
  periodKwh,
  tariffAt,
} from "../src/domain/model.ts";
import { dayStart, isoToDay } from "../src/domain/time.ts";
import { hourlyReadings, makeBill, rawData, SHARES, TARIFF } from "./helpers.ts";

const first = isoToDay("2026-06-01");

describe("buildModel: usage", () => {
  it("sums metered usage by Sydney day", () => {
    const model = buildModel(rawData(hourlyReadings(first, 3, 100), []));
    const stat = model.days.get(first)!;
    expect(stat.metered.rest).toBe(0);
    expect(stat.metered.c1).toBeCloseTo(50);
    expect(dayKwh(model, first)).toBeCloseTo(100);
    expect(stat.missingSec).toBe(0);
  });

  it("keeps the first and last partial days from counting as gaps", () => {
    const readings = hourlyReadings(first, 2, 100);
    // drop the first 5 hours: the data simply starts later that day
    for (const column of [readings.t, readings.dur, ...Object.values(readings.kwh)]) column.splice(0, 5);
    const model = buildModel(rawData(readings, []));
    expect(model.days.get(first)!.missingSec).toBe(0);
    expect(model.dataStart).toBe(dayStart(first) + 5 * 3600);
  });
});

describe("buildModel: gap estimate from the covering bill", () => {
  const days = 10;
  const gapDay = first + 4;
  const bill = makeBill({ start: first, end: first + days - 1, kwh: 1000, amountDue: 400 });

  it("counts the gap as no data and fills the totals from the bill", () => {
    const model = buildModel(rawData(hourlyReadings(first, days, 100, [gapDay]), [bill]));
    const stat = model.days.get(gapDay)!;
    expect(stat.metered.rest).toBe(0);
    expect(stat.missingSec).toBe(86400);
    // a tenth of the bill's usage falls on the one missing day
    expect(stat.estimate.rest + stat.estimate.c1 + stat.estimate.c2 + stat.estimate.c3).toBeCloseTo(100);
    expect(dayKwh(model, gapDay)).toBeCloseTo(100);
    // the estimate follows each circuit's share of what was metered that quarter (the main clamp is spread)
    expect(stat.estimate.rest).toBe(0);
    expect(stat.estimate.c3).toBeCloseTo(100 * 0.2);
    expect(periodKwh(model, { start: first, end: first + days - 1 })).toBeCloseTo(1000);
  });

  it("still fills the gap from the bill's total when that total is withheld from the bill", () => {
    const withheld = makeBill({ start: first, end: first + days - 1, kwh: null, estimateKwh: 1000, amountDue: 400 });
    const model = buildModel(rawData(hourlyReadings(first, days, 100, [gapDay]), [withheld]));
    expect(dayKwh(model, gapDay)).toBeCloseTo(100);
  });

  it("records the gap itself", () => {
    const model = buildModel(rawData(hourlyReadings(first, days, 100, [gapDay]), [bill]));
    expect(model.gaps).toEqual([{ start: dayStart(gapDay), end: dayStart(gapDay + 1) }]);
  });

  it("leaves days with no covering bill unestimated", () => {
    const model = buildModel(rawData(hourlyReadings(first, days, 100, [gapDay]), []));
    expect(dayKwh(model, gapDay)).toBe(0);
    expect(model.days.get(gapDay)!.missingSec).toBe(86400);
  });

  it("adds nothing for a bill quarter with no gap", () => {
    const model = buildModel(rawData(hourlyReadings(first, days, 100), [bill]));
    expect(periodKwh(model, { start: first, end: first + days - 1 })).toBeCloseTo(1000);
    expect(model.days.get(first)!.estimate.rest).toBe(0);
  });
});

describe("tariffs and daily $", () => {
  const older = { from: isoToDay("2025-01-01"), usagePerKwh: 0.3, supplyPerDay: 1 };

  it("uses the tariff in force on each day", () => {
    const tariffs = [TARIFF, older];
    expect(tariffAt(tariffs, isoToDay("2025-07-29"))).toBe(older);
    expect(tariffAt(tariffs, isoToDay("2025-07-30"))).toBe(TARIFF);
    expect(tariffAt(tariffs, isoToDay("2024-12-31"))).toBeNull();
  });

  it("prices a day at kWh × rate plus supply", () => {
    const model = buildModel(rawData(hourlyReadings(first, 2, 80), []));
    const cost = dayCost(model, first)!;
    expect(cost.usage).toBeCloseTo(80 * 0.33);
    expect(cost.supply).toBeCloseTo(1);
    expect(cost.credit).toBe(0);
    expect(cost.total).toBeCloseTo(80 * 0.33 + 1);
  });

  it("has no $ for a day before the first tariff", () => {
    const model = buildModel(rawData(hourlyReadings(isoToDay("2024-12-01"), 2, 80), []));
    expect(dayCost(model, isoToDay("2024-12-01"))).toBeNull();
  });

  it("spreads supply and credits over the days so a billed quarter equals the bill", () => {
    // The 29 Jul – 28 Oct 2026 bill: 92 days, 7,000 kWh, $400 credit, $2,002 due.
    const start = isoToDay("2026-07-29");
    const bill = makeBill({
      start,
      end: isoToDay("2026-10-28"),
      kwh: 7000,
      amountDue: 2002,
      credits: 400,
      creditsSource: "bill",
    });
    const model = buildModel(rawData(hourlyReadings(start, 92, 7000 / 92), [bill]));
    const total = periodCost(model, { start, end: bill.end })!;
    expect(total).toBeCloseTo(2002, 1);
    // a single day carries 1/92 of the credit
    expect(dayCost(model, start)!.credit).toBeCloseTo(400 / 92);
  });
});
