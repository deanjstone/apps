import { describe, expect, it } from "vitest";
import { dayShares, spreadRest } from "../src/domain/spread.ts";
import { dayStart, isoToDay } from "../src/domain/time.ts";
import type { Readings } from "../src/domain/types.ts";

const first = isoToDay("2026-06-01");

/** One hourly row per entry: [day offset, rest, c1, c2, c3] in kWh. */
const rowsOf = (rows: Array<[number, number, number, number, number]>): Readings => {
  const readings: Readings = { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } };
  for (const [offset, rest, c1, c2, c3] of rows) {
    readings.t.push(dayStart(first + offset));
    readings.dur.push(3600);
    readings.kwh.rest.push(rest);
    readings.kwh.c1.push(c1);
    readings.kwh.c2.push(c2);
    readings.kwh.c3.push(c3);
  }
  return readings;
};

const sumAll = (readings: Readings): number =>
  readings.kwh.rest.reduce((sum, value) => sum + value, 0) +
  readings.kwh.c1.reduce((sum, value) => sum + value, 0) +
  readings.kwh.c2.reduce((sum, value) => sum + value, 0) +
  readings.kwh.c3.reduce((sum, value) => sum + value, 0);

describe("spreadRest", () => {
  it("keeps the three circuits adding up to the house total, and leaves rest at zero", () => {
    const readings = rowsOf([
      [0, 4, 2, 1, 1],
      [1, 3, 1, 1, 2],
      [1, 0, 2, 0, 2],
    ]);
    const spread = spreadRest(readings, dayShares(readings, first, first + 1));
    expect(sumAll(spread)).toBeCloseTo(sumAll(readings), 10);
    expect(spread.kwh.rest.every((value) => value === 0)).toBe(true);
  });

  it("does not change the raw readings", () => {
    const readings = rowsOf([[0, 4, 2, 1, 1]]);
    spreadRest(readings, dayShares(readings, first, first));
    expect(readings.kwh.rest[0]).toBe(4);
    expect(readings.kwh.c1[0]).toBe(2);
  });
});

describe("dayShares", () => {
  it("gives a day with only main usage the shares of the days before it", () => {
    const readings = rowsOf([
      [0, 0, 2, 1, 1],
      [1, 4, 0, 0, 0],
    ]);
    const shares = dayShares(readings, first, first + 1);
    const spread = spreadRest(readings, shares);
    expect(spread.kwh.c1[1]).toBeCloseTo(2);
    expect(spread.kwh.c2[1]).toBeCloseTo(1);
    expect(spread.kwh.c3[1]).toBeCloseTo(1);
  });

  it("splits a day with no circuit usage in thirds when no day before has any", () => {
    const readings = rowsOf([[0, 3, 0, 0, 0]]);
    const shares = dayShares(readings, first, first);
    expect(shares.get(first)!.c1).toBeCloseTo(1 / 3);
    expect(spreadRest(readings, shares).kwh.c3[0]).toBeCloseTo(1);
  });

  it("gives a long-outage day in a bill the shares of the rest of that bill period, not thirds", () => {
    const readings = rowsOf([
      [0, 3, 0, 0, 0],
      [40, 0, 6, 3, 1],
      [50, 0, 1, 1, 8],
    ]);
    const share = dayShares(readings, first, first + 50, [], [{ start: first, end: first + 45 }]).get(first)!;
    expect(share.c1).toBeCloseTo(0.6);
    expect(share.c3).toBeCloseTo(0.1);
  });

  it("gives a long-outage day in no bill the shares of the nearest measured day", () => {
    const readings = rowsOf([
      [0, 3, 0, 0, 0],
      [40, 0, 6, 3, 1],
      [50, 0, 1, 1, 8],
    ]);
    const share = dayShares(readings, first, first + 50).get(first)!;
    expect(share.c1).toBeCloseTo(0.6);
    expect(share.c2).toBeCloseTo(0.3);
  });

  it("gives each day shares that sum to 1 across the circuits", () => {
    const readings = rowsOf([
      [0, 4, 2, 1, 1],
      [1, 0, 3, 3, 0],
    ]);
    for (const share of dayShares(readings, first, first + 1).values()) {
      expect(share.c1 + share.c2 + share.c3).toBeCloseTo(1, 10);
    }
  });
});
