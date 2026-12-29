import { describe, expect, it } from "vitest";
import { makeBill } from "./helpers.ts";
import {
  billQuarterAt,
  customRange,
  percentChange,
  presetPeriod,
  QUARTER_DAYS,
  samePeriodLastYear,
  stepPeriod,
} from "../src/domain/periods.ts";
import { dayToIso, isoToDay } from "../src/domain/time.ts";
import type { Bill, Period } from "../src/domain/types.ts";

const bill = (id: string, start: string, end: string): Bill => ({
  id,
  start: isoToDay(start),
  end: isoToDay(end),
  amountDue: 0,
  kwh: 0,
  kwhPerDayLastYear: null,
  costPerDay: 0,
  credits: null,
  creditsSource: null,
  source: "test",
});

const bills = [
  bill("b3", "2025-10-31", "2026-01-28"),
  bill("b4", "2026-01-29", "2026-04-27"),
  bill("b5", "2026-04-28", "2026-07-28"),
  bill("b6", "2026-07-29", "2026-10-28"),
];

const iso = (period: Period) => [dayToIso(period.start), dayToIso(period.end)];

describe("billQuarterAt", () => {
  it("returns the bill whose period holds the day", () => {
    expect(iso(billQuarterAt(isoToDay("2026-05-15"), bills)!)).toEqual(["2026-04-28", "2026-07-28"]);
  });

  it("projects the quarter in progress after the last bill", () => {
    // 91 days from 29 Oct 2026
    expect(iso(billQuarterAt(isoToDay("2026-11-10"), bills)!)).toEqual(["2026-10-29", "2027-01-27"]);
  });

  it("projects further quarters when the day is past the next one", () => {
    expect(iso(billQuarterAt(isoToDay("2027-02-10"), bills)!)).toEqual(["2027-01-28", "2027-04-28"]);
  });

  it("steps by calendar months after a monthly bill", () => {
    const monthly = [...bills, { ...bill("o1", "2026-11-14", "2026-12-09"), cycleMonths: 1 }];
    expect(iso(billQuarterAt(isoToDay("2026-12-18"), monthly)!)).toEqual(["2026-12-10", "2027-01-09"]);
    expect(iso(billQuarterAt(isoToDay("2027-01-16"), monthly)!)).toEqual(["2027-01-10", "2027-02-09"]);
  });

  it("returns null before the first bill", () => {
    expect(billQuarterAt(isoToDay("2025-01-01"), bills)).toBeNull();
  });
});

describe("samePeriodLastYear", () => {
  it("shifts both ends back one calendar year", () => {
    const period = { start: isoToDay("2026-10-29"), end: isoToDay("2027-01-29") };
    expect(iso(samePeriodLastYear(period))).toEqual(["2025-10-29", "2026-01-29"]);
  });
});

describe("percentChange", () => {
  it("is relative to last year", () => {
    expect(percentChange(121, 100)).toBeCloseTo(21);
    expect(percentChange(80, 100)).toBeCloseTo(-20);
  });

  it("is null without a baseline", () => {
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(5, null)).toBeNull();
  });
});

describe("presets", () => {
  const anchor = isoToDay("2026-11-06"); // a Friday

  it("day is the anchor day", () => {
    expect(iso(presetPeriod("day", anchor, bills))).toEqual(["2026-11-06", "2026-11-06"]);
  });

  it("week runs Monday to Sunday", () => {
    expect(iso(presetPeriod("week", anchor, bills))).toEqual(["2026-11-02", "2026-11-08"]);
  });

  it("month is the calendar month", () => {
    expect(iso(presetPeriod("month", anchor, bills))).toEqual(["2026-11-01", "2026-11-30"]);
  });

  it("quarter is the bill quarter", () => {
    expect(iso(presetPeriod("quarter", anchor, bills))).toEqual(["2026-10-29", "2027-01-27"]);
  });

  it("year is the calendar year", () => {
    expect(iso(presetPeriod("year", anchor, bills))).toEqual(["2026-01-01", "2026-12-31"]);
  });
});

describe("stepPeriod", () => {
  it("steps a day and a week by their length", () => {
    const day = presetPeriod("day", isoToDay("2026-11-06"), bills);
    expect(iso(stepPeriod("day", day, -1, bills))).toEqual(["2026-11-05", "2026-11-05"]);
    const week = presetPeriod("week", isoToDay("2026-10-16"), bills);
    expect(iso(stepPeriod("week", week, 1, bills))).toEqual(["2026-10-19", "2026-10-25"]);
  });

  it("steps a month to the neighbouring calendar month", () => {
    const month = presetPeriod("month", isoToDay("2026-03-10"), bills);
    expect(iso(stepPeriod("month", month, -1, bills))).toEqual(["2026-02-01", "2026-02-28"]);
  });

  it("steps a bill quarter to the neighbouring bill", () => {
    const quarter = presetPeriod("quarter", isoToDay("2026-05-15"), bills);
    expect(iso(stepPeriod("quarter", quarter, -1, bills))).toEqual(["2026-01-29", "2026-04-27"]);
    expect(iso(stepPeriod("quarter", quarter, 1, bills))).toEqual(["2026-07-29", "2026-10-28"]);
  });

  it("steps a custom range by its own length", () => {
    const range = customRange(isoToDay("2026-03-01"), isoToDay("2026-03-10"));
    expect(iso(stepPeriod("custom", range, 1, bills))).toEqual(["2026-03-11", "2026-03-20"]);
    expect(iso(stepPeriod("custom", range, -1, bills))).toEqual(["2026-02-19", "2026-02-28"]);
  });
});

describe("stepping back past the oldest bill", () => {
  it("steps to the 91 days before the oldest bill, not back onto the same period", () => {
    const bills = [makeBill({ id: "oldest", start: 1000, end: 1089, kwh: null, amountDue: 1 })];
    const previous = stepPeriod("quarter", { start: 1000, end: 1089 }, -1, bills);
    expect(previous).toEqual({ start: 1000 - QUARTER_DAYS, end: 999 });
  });
});
