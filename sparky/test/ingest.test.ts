import { describe, expect, it } from "vitest";
import { mergeReadings, type IngestedReadings } from "../src/domain/ingest.ts";
import type { Readings } from "../src/domain/types.ts";

const readings = (t: number[], dur: number[], rest: number[]): Readings => ({
  t,
  dur,
  kwh: { rest, c1: rest.map(() => 0), c2: rest.map(() => 0), c3: rest.map(() => 0) },
});

const ingested = (
  t: number[],
  dur: number[],
  kwh: Partial<Record<"rest" | "c1" | "c2" | "c3", Array<number | null>>>,
): IngestedReadings => ({
  t,
  dur,
  kwh: {
    rest: kwh.rest ?? t.map(() => null),
    c1: kwh.c1 ?? t.map(() => null),
    c2: kwh.c2 ?? t.map(() => null),
    c3: kwh.c3 ?? t.map(() => null),
  },
});

const totalRest = (data: Readings): number => data.kwh.rest.reduce((sum, value) => sum + value, 0);

const hourTotal = (data: Readings, channel: "rest" | "c1" | "c2" | "c3", hour: number): number =>
  data.t.reduce((sum, at, index) => (at >= hour && at < hour + 3600 ? sum + (data.kwh[channel][index] ?? 0) : sum), 0);

describe("mergeReadings", () => {
  it("keeps every channel's hourly total when one reading lands off the quarter grid", () => {
    const uploaded = ingested([0, 420], [3600, 900], { rest: [4, 1], c1: [4, null], c2: [4, null], c3: [4, null] });
    const merged = mergeReadings(readings([], [], []), uploaded);
    for (const channel of ["rest", "c1", "c2", "c3"] as const) {
      expect(hourTotal(merged, channel, 0)).toBeCloseTo(4);
    }
  });

  it("keeps the other channels' hourly totals when four quarter posts land on one channel", () => {
    const uploaded = ingested([0, 0, 900, 1800, 2700], [3600, 900, 900, 900, 900], {
      rest: [4, null, null, null, null],
      c1: [4, 1, 1, 1, 1],
      c2: [4, null, null, null, null],
      c3: [4, null, null, null, null],
    });
    const merged = mergeReadings(readings([], [], []), uploaded);
    for (const channel of ["rest", "c1", "c2", "c3"] as const) {
      expect(hourTotal(merged, channel, 0)).toBeCloseTo(4);
    }
  });

  it("keeps every seed row an upload does not measure, and sorts the result", () => {
    const seed = readings([100, 200, 300], [900, 900, 900], [1, 2, 3]);
    const uploaded = readings([250], [900], [9]);
    const merged = mergeReadings(seed, uploaded);
    expect(merged.t).toEqual([100, 200, 250, 300]);
    expect(merged.kwh.rest).toEqual([1, 2, 9, 3]);
  });

  it("lets an upload replace the seed row at the same instant and interval", () => {
    const seed = readings([3600, 4500], [900, 900], [1, 2]);
    const uploaded = readings([3600], [900], [7]);
    const merged = mergeReadings(seed, uploaded);
    expect(merged.t).toEqual([3600, 4500]);
    expect(merged.kwh.rest).toEqual([7, 2]);
    expect(merged.dur).toEqual([900, 900]);
  });

  it("drops an hourly upload in an hour that already has 15-minute rows", () => {
    const seed = readings([0, 900, 1800, 2700], [900, 900, 900, 900], [1, 1, 1, 1]);
    const uploaded = ingested([0], [3600], { rest: [4] });
    const merged = mergeReadings(seed, uploaded);
    expect(merged.dur).toEqual([900, 900, 900, 900]);
    expect(totalRest(merged)).toBe(4);
  });

  it("keeps an hourly total when only some quarters of its hour are measured", () => {
    const empty = readings([], [], []);
    const uploaded = ingested([1800, 2700, 0], [900, 900, 3600], { rest: [1, 1, 4] });
    const merged = mergeReadings(empty, uploaded);
    expect(merged.dur).toEqual([900, 900, 900, 900]);
    expect(merged.t).toEqual([0, 900, 1800, 2700]);
    expect(totalRest(merged)).toBe(4);
  });

  it("replaces an hourly seed hour with 15-minute upload rows", () => {
    const seed = readings([3600], [3600], [5]);
    const uploaded = ingested([3600, 4500, 5400, 6300], [900, 900, 900, 900], { rest: [1, 1, 1, 1] });
    const merged = mergeReadings(seed, uploaded);
    expect(merged.dur).toEqual([900, 900, 900, 900]);
    expect(totalRest(merged)).toBe(4);
  });

  it("never counts two overlapping uploads twice", () => {
    const empty = readings([], [], []);
    const uploaded = ingested([0, 900, 1800, 2700, 0], [900, 900, 900, 900, 3600], {
      rest: [1, 1, 1, 1, 4],
    });
    const merged = mergeReadings(empty, uploaded);
    expect(merged.dur).toEqual([900, 900, 900, 900]);
    expect(totalRest(merged)).toBe(4);
  });

  it("keeps the seed's other channels when an upload gives only one channel", () => {
    const seed: Readings = {
      t: [3600],
      dur: [900],
      kwh: { rest: [2], c1: [3], c2: [4], c3: [5] },
    };
    const uploaded = ingested([3600], [900], { rest: [9] });
    const merged = mergeReadings(seed, uploaded);
    expect(merged.kwh.rest).toEqual([9]);
    expect(merged.kwh.c1).toEqual([3]);
    expect(merged.kwh.c2).toEqual([4]);
    expect(merged.kwh.c3).toEqual([5]);
  });

  it("returns the seed unchanged when nothing was ingested", () => {
    const seed = readings([100, 200], [900, 900], [1, 2]);
    expect(mergeReadings(seed, readings([], [], []))).toEqual(seed);
  });
});

describe("merging a long hourly upload over 15-minute data", () => {
  it("merges 120 days of hourly rows over 15-minute rows well under a second", () => {
    const days = 120;
    const quarters = days * 24 * 4;
    const hours = days * 24;
    const start = 1_767_225_600; // an invented start, on a whole hour
    const fineT = Array.from({ length: quarters }, (_, index) => start + index * 900);
    const hourT = Array.from({ length: hours }, (_, index) => start + index * 3600);
    const quarterValues = fineT.map(() => 0.25);
    const seed: Readings = {
      t: fineT,
      dur: fineT.map(() => 900),
      kwh: { rest: quarterValues, c1: quarterValues, c2: quarterValues, c3: quarterValues },
    };
    const hourValues = hourT.map(() => 1);
    const hourly = ingested(hourT, hourT.map(() => 3600), { rest: hourValues, c1: hourValues, c2: hourValues, c3: hourValues });
    const began = performance.now();
    const merged = mergeReadings(seed, hourly);
    const elapsed = performance.now() - began;
    expect(merged.t.length).toBe(quarters);
    expect(elapsed).toBeLessThan(1000);
  }, 60_000);
});
