import { describe, expect, it } from "vitest";
import {
  addMonths,
  addYears,
  dayLengthSec,
  dayOf,
  dayStart,
  dayToIso,
  isoToDay,
  sydneyOffsetMinutes,
  tzLabel,
} from "../src/domain/time.ts";

const intlParts = new Intl.DateTimeFormat("en-AU", {
  timeZone: "Australia/Sydney",
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const intlOffsetMinutes = (epochSec: number): number => {
  const parts = Object.fromEntries(
    intlParts.formatToParts(new Date(epochSec * 1000)).map((part) => [part.type, part.value]),
  );
  const local = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return Math.round((local - epochSec * 1000) / 60000);
};

describe("sydneyOffsetMinutes", () => {
  it("agrees with Intl for every hour from 2024 to 2028", () => {
    const from = Date.UTC(2024, 0, 1) / 1000;
    const to = Date.UTC(2028, 0, 1) / 1000;
    for (let t = from; t < to; t += 1800) {
      expect(sydneyOffsetMinutes(t)).toBe(intlOffsetMinutes(t));
    }
  });

  it("labels AEDT in summer and AEST in winter", () => {
    expect(tzLabel(Date.UTC(2026, 10, 6) / 1000)).toBe("AEDT");
    expect(tzLabel(Date.UTC(2026, 6, 1) / 1000)).toBe("AEST");
  });
});

describe("local days", () => {
  it("round-trips ISO dates", () => {
    expect(dayToIso(isoToDay("2026-11-06"))).toBe("2026-11-06");
    expect(dayToIso(isoToDay("2024-02-29"))).toBe("2024-02-29");
    expect(isoToDay("2026-11-07") - isoToDay("2026-11-06")).toBe(1);
  });

  it("buckets an instant by its Sydney date", () => {
    // 2026-11-06 13:30 UTC is 00:30 local time on the 7th
    expect(dayToIso(dayOf(Date.UTC(2026, 10, 6, 13, 30) / 1000))).toBe("2026-11-07");
    // 2026-11-06 12:30 UTC is 23:30 local time on the 6th
    expect(dayToIso(dayOf(Date.UTC(2026, 10, 6, 12, 30) / 1000))).toBe("2026-11-06");
  });

  it("starts a day at local midnight", () => {
    const day = isoToDay("2026-11-06");
    expect(dayStart(day)).toBe(Date.UTC(2026, 10, 5, 13, 0) / 1000);
    expect(dayStart(isoToDay("2026-07-01"))).toBe(Date.UTC(2026, 5, 30, 14, 0) / 1000);
  });

  it("gives DST days 23 and 25 hours", () => {
    expect(dayLengthSec(isoToDay("2025-10-05"))).toBe(23 * 3600);
    expect(dayLengthSec(isoToDay("2026-04-05"))).toBe(25 * 3600);
    expect(dayLengthSec(isoToDay("2026-11-06"))).toBe(24 * 3600);
  });
});

describe("calendar shifts", () => {
  it("moves a year back to the same calendar date", () => {
    expect(dayToIso(addYears(isoToDay("2026-10-29"), -1))).toBe("2025-10-29");
  });

  it("clamps 29 Feb to 28 Feb in a non-leap year", () => {
    expect(dayToIso(addYears(isoToDay("2028-02-29"), -1))).toBe("2027-02-28");
  });

  it("adds months and clamps the day of month", () => {
    expect(dayToIso(addMonths(isoToDay("2026-01-29"), 1))).toBe("2026-02-28");
    expect(dayToIso(addMonths(isoToDay("2026-01-15"), -2))).toBe("2025-11-15");
  });
});
