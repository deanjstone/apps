import { describe, expect, it } from "vitest";
import { detectGaps } from "../src/domain/gaps.ts";
import type { Readings } from "../src/domain/types.ts";

const HOUR = 3600;

const readingsFrom = (rows: Array<[number, number, number, number]>, dur = HOUR, t0 = 1_700_000_000): Readings => ({
  t: rows.map((_, index) => t0 + index * dur),
  dur: rows.map(() => dur),
  kwh: {
    rest: rows.map((row) => row[0]),
    c1: rows.map((row) => row[1]),
    c2: rows.map((row) => row[2]),
    c3: rows.map((row) => row[3]),
  },
});

describe("detectGaps", () => {
  it("finds a run of 4 identical readings", () => {
    const flat: [number, number, number, number] = [0.0134, 0.0051, 0.0039, 0.012];
    const readings = readingsFrom([[1, 1, 1, 1], [2, 2, 2, 2], flat, flat, flat, flat, [3, 3, 3, 3]]);
    const { gaps, missing } = detectGaps(readings);
    expect(gaps).toEqual([{ start: readings.t[2]!, end: readings.t[5]! + HOUR }]);
    expect(missing).toEqual([false, false, true, true, true, true, false]);
  });

  it("leaves a run of 3 identical readings alone", () => {
    const flat: [number, number, number, number] = [0.5, 0.1, 0.1, 0.1];
    const readings = readingsFrom([[1, 1, 1, 1], flat, flat, flat, [2, 2, 2, 2]]);
    expect(detectGaps(readings).gaps).toEqual([]);
  });

  it("treats a run of 4 exact zeros as a gap", () => {
    const zero: [number, number, number, number] = [0, 0, 0, 0];
    const readings = readingsFrom([[1, 1, 1, 1], zero, zero, zero, zero, [2, 2, 2, 2]]);
    expect(detectGaps(readings).gaps).toHaveLength(1);
  });

  it("compares to 4 decimal places", () => {
    const readings = readingsFrom([
      [0.01341, 0.0051, 0.0039, 0.012],
      [0.01344, 0.0051, 0.0039, 0.012],
      [0.01339, 0.0051, 0.0039, 0.012],
      [0.01342, 0.0051, 0.0039, 0.012],
    ]);
    expect(detectGaps(readings).gaps).toHaveLength(1);
  });

  it("does not join a run across a hole in the rows", () => {
    const flat: [number, number, number, number] = [0.5, 0.1, 0.1, 0.1];
    const readings = readingsFrom([flat, flat, flat, flat]);
    readings.t[2] = readings.t[2]! + HOUR;
    readings.t[3] = readings.t[3]! + HOUR;
    expect(detectGaps(readings).gaps).toEqual([]);
  });

  it("merges the flat runs on each side of a break into separate gaps", () => {
    const a: [number, number, number, number] = [0.5, 0.1, 0.1, 0.1];
    const b: [number, number, number, number] = [0.7, 0.2, 0.2, 0.2];
    const readings = readingsFrom([a, a, a, a, [9, 9, 9, 9], b, b, b, b]);
    expect(detectGaps(readings).gaps).toHaveLength(2);
  });

  it("works on 15 minute rows", () => {
    const flat: [number, number, number, number] = [0.01, 0.01, 0.01, 0.01];
    const readings = readingsFrom([flat, flat, flat, flat], 900);
    expect(detectGaps(readings).gaps).toEqual([{ start: readings.t[0]!, end: readings.t[3]! + 900 }]);
  });
});
