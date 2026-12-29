import { describe, expect, it } from "vitest";
import { FIRST_TARIFF, SECOND_TARIFF, SECOND_TIME_OF_USE_TARIFF, TARIFFS } from "../scripts/seed/bills.ts";
import { buildModel, dayCost } from "../src/domain/model.ts";
import { isoToDay } from "../src/domain/time.ts";
import { hourlyReadings, rawData } from "./helpers.ts";

const switchDay = isoToDay("2026-10-12");
const model = buildModel({ ...rawData(hourlyReadings(switchDay - 1, 2, 80), []), tariffs: TARIFFS });

describe("the tariffs on file", () => {
  it("prices the day before 12 Oct 2026 at the first retailer's rates", () => {
    const cost = dayCost(model, switchDay - 1)!;
    expect(cost.usage).toBeCloseTo(80 * FIRST_TARIFF.usagePerKwh, 6);
    expect(cost.supply).toBeCloseTo(FIRST_TARIFF.supplyPerDay, 6);
  });

  it("prices 12 Oct 2026 at the second retailer's rates", () => {
    const cost = dayCost(model, switchDay)!;
    expect(cost.usage).toBeCloseTo(80 * SECOND_TARIFF.usagePerKwh, 6);
    expect(cost.supply).toBeCloseTo(SECOND_TARIFF.supplyPerDay, 6);
  });
});

describe("the second retailer's time-of-use tariff", () => {
  // 9 Nov 2026 is a Monday; 8 of its 24 hourly readings fall in 9am–5pm.
  const monday = isoToDay("2026-11-09");
  const shift = buildModel({ ...rawData(hourlyReadings(monday - 1, 2, 24), []), tariffs: TARIFFS });

  it("prices weekday 9am–5pm usage at the off-peak rate", () => {
    expect(dayCost(shift, monday)!.usage).toBeCloseTo(16 * SECOND_TIME_OF_USE_TARIFF.usagePerKwh + 8 * SECOND_TIME_OF_USE_TARIFF.offPeakPerKwh!, 6);
  });

  it("prices the whole weekend at peak", () => {
    expect(dayCost(shift, monday - 1)!.usage).toBeCloseTo(24 * SECOND_TIME_OF_USE_TARIFF.usagePerKwh, 6);
  });
});
