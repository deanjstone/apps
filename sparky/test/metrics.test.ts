import { describe, expect, it } from "vitest";
import { buildModel } from "../src/domain/model.ts";
import {
  billRows,
  billSplit,
  dayChannelCost,
  circuitCards,
  historySeries,
  projectBill,
  quarterToDate,
} from "../src/domain/metrics.ts";
import { billQuarterAt } from "../src/domain/periods.ts";
import { dayStart, isoToDay } from "../src/domain/time.ts";
import { CHANNELS } from "../src/domain/types.ts";
import type { Readings } from "../src/domain/types.ts";
import { hourlyReadings, makeBill, rawData, TARIFF } from "./helpers.ts";

const concat = (a: Readings, b: Readings): Readings => ({
  t: [...a.t, ...b.t],
  dur: [...a.dur, ...b.dur],
  kwh: {
    rest: [...a.kwh.rest, ...b.kwh.rest],
    c1: [...a.kwh.c1, ...b.kwh.c1],
    c2: [...a.kwh.c2, ...b.kwh.c2],
    c3: [...a.kwh.c3, ...b.kwh.c3],
  },
});

const truncate = (readings: Readings, rows: number): Readings => ({
  t: readings.t.slice(0, rows),
  dur: readings.dur.slice(0, rows),
  kwh: {
    rest: readings.kwh.rest.slice(0, rows),
    c1: readings.kwh.c1.slice(0, rows),
    c2: readings.kwh.c2.slice(0, rows),
    c3: readings.kwh.c3.slice(0, rows),
  },
});

const qStart = isoToDay("2026-10-29");
const lyStart = isoToDay("2025-10-29");
const quarter = { start: qStart, end: qStart + 90 };

// 6.5 days of this quarter at 80 kWh/day, and the same days last year at 60 kWh/day
const sixAndAHalf = truncate(hourlyReadings(qStart, 7, 80), 6 * 24 + 12);
const lastYear = hourlyReadings(lyStart, 7, 60);

const prevBill = makeBill({
  start: isoToDay("2026-07-29"),
  end: isoToDay("2026-10-28"),
  kwh: 7000,
  amountDue: 2000,
  credits: 400,
  creditsSource: "bill",
});

describe("quarterToDate", () => {
  const model = buildModel(rawData(concat(lastYear, sixAndAHalf), [prevBill]));

  it("counts the days elapsed to the last reading, including a part day", () => {
    const toDate = quarterToDate(model, quarter);
    expect(toDate.elapsedDays).toBeCloseTo(6.5);
    expect(toDate.kwh).toBeCloseTo(520);
    expect(toDate.kwhPerDay).toBeCloseTo(80);
  });

  it("compares with the same days last year", () => {
    const toDate = quarterToDate(model, quarter);
    expect(toDate.lastYearKwh).toBeCloseTo(390);
    expect(toDate.changePct).toBeCloseTo(33.33, 1);
  });

  it("prices $ so far before credits", () => {
    const toDate = quarterToDate(model, quarter);
    expect(toDate.cost).toBeCloseTo(520 * 0.33 + 6.5 * 1, 1);
  });

  it("splits the house total across the three circuits, largest first", () => {
    const toDate = quarterToDate(model, quarter);
    expect(toDate.channels.map((channel) => channel.id).sort()).toEqual(["c1", "c2", "c3"]);
    expect(toDate.channels[0]!.share).toBeCloseTo(50);
    expect(toDate.channels.reduce((sum, channel) => sum + channel.share, 0)).toBeCloseTo(100);
  });
});

describe("projectBill", () => {
  it("projects the days so far over the quarter, before any discount", () => {
    const model = buildModel(rawData(concat(lastYear, sixAndAHalf), [prevBill]));
    const projection = projectBill(model, quarter)!;
    expect(projection.billed).toBe(false);
    expect(projection.amount).toBeCloseTo(80 * 91 * 0.33 + 91 * 1, 1);
  });

  it("is the bill itself for a closed quarter", () => {
    const start = isoToDay("2026-07-29");
    const model = buildModel(rawData(hourlyReadings(start, 92, 7000 / 92), [prevBill]));
    const closed = billQuarterAt(start + 10, model.bills)!;
    const projection = projectBill(model, closed)!;
    expect(projection.billed).toBe(true);
    expect(projection.amount).toBe(2000);
  });

  it("is null before any reading in the quarter", () => {
    const model = buildModel(rawData(lastYear, [prevBill]));
    expect(projectBill(model, quarter)).toBeNull();
  });
});

describe("historySeries", () => {
  const first = isoToDay("2026-06-01");
  const gapDay = first + 2;
  const bill = makeBill({ start: first, end: first + 9, kwh: 1000, amountDue: 400 });
  const model = buildModel(rawData(hourlyReadings(first, 10, 100, [gapDay]), [bill]));

  it("draws a gap day as a gap, never as zero", () => {
    const series = historySeries(model, "custom", { start: first, end: first + 9 }, "kwh");
    expect(series.granularity).toBe("day");
    expect(series.points[2]).toMatchObject({ kind: "gap", value: null });
    expect(series.points[1]).toMatchObject({ kind: "ok" });
    expect(series.points[1]!.value).toBeCloseTo(100);
  });

  it("includes the gap estimate in the total", () => {
    const series = historySeries(model, "custom", { start: first, end: first + 9 }, "kwh");
    expect(series.total).toBeCloseTo(1000);
  });

  it("shows a day by the hour with gap hours hatched", () => {
    const series = historySeries(model, "day", { start: gapDay, end: gapDay }, "kwh");
    expect(series.granularity).toBe("hour");
    expect(series.points).toHaveLength(24);
    expect(series.points.every((point) => point.kind === "gap")).toBe(true);
    expect(series.total).toBeCloseTo(100);
  });

  it("overlays the same period last year with a % change", () => {
    const withLastYear = buildModel(
      rawData(
        concat(hourlyReadings(isoToDay("2025-06-01"), 10, 50), hourlyReadings(first, 10, 100)),
        [],
      ),
    );
    const series = historySeries(withLastYear, "custom", { start: first, end: first + 9 }, "kwh");
    expect(series.points[0]!.lastYear).toBeCloseTo(50);
    expect(series.lastYearTotal).toBeCloseTo(500);
    expect(series.changePct).toBeCloseTo(100);
  });

  it("switches to $ with the tariff in force each day", () => {
    const series = historySeries(model, "custom", { start: first + 3, end: first + 4 }, "cost");
    expect(series.points[0]!.value).toBeCloseTo(dayChannelCost(model, first + 3)!, 6);
    expect(series.unit).toBe("$");
  });

  it("compares only the elapsed part of a period that runs past the data", () => {
    // 10 days of this year at 100 kWh/day against a full 20 days last year at 50 kWh/day
    const partial = buildModel(
      rawData(concat(hourlyReadings(isoToDay("2025-06-01"), 20, 50), hourlyReadings(first, 10, 100)), []),
    );
    const series = historySeries(partial, "custom", { start: first, end: first + 19 }, "kwh");
    expect(series.total).toBeCloseTo(1000);
    expect(series.lastYearTotal).toBeCloseTo(500);
    expect(series.changePct).toBeCloseTo(100);
  });

  it("compares a part day with the same hours of the day last year", () => {
    const halfDay = truncate(hourlyReadings(first, 1, 100), 12);
    const lastYearDay = hourlyReadings(isoToDay("2025-06-01"), 1, 50);
    const partial = buildModel(rawData(concat(lastYearDay, halfDay), []));
    const series = historySeries(partial, "day", { start: first, end: first }, "kwh");
    expect(series.total).toBeCloseTo(50);
    expect(series.lastYearTotal).toBeCloseTo(25);
  });

  it("buckets a year by month", () => {
    const year = { start: isoToDay("2026-01-01"), end: isoToDay("2026-12-31") };
    expect(historySeries(model, "year", year, "kwh").granularity).toBe("month");
  });
});

describe("circuitCards", () => {
  it("gives each channel kWh/day, share, change vs last year and a 30 day sparkline", () => {
    const model = buildModel(rawData(concat(lastYear, sixAndAHalf), [prevBill]));
    const cards = circuitCards(model, quarter);
    expect(cards.map((card) => card.id)).toEqual(["c1", "c2", "c3"]);
    const c1 = cards.find((card) => card.id === "c1")!;
    expect(c1.kwhPerDay).toBeCloseTo(40);
    expect(c1.share).toBeCloseTo(50);
    expect(c1.changePct).toBeCloseTo(33.33, 1);
    expect(c1.spark).toHaveLength(30);
  });
});

describe("billRows", () => {
  it("reports each bill with $/day, kWh/day, change vs last year and bill match", () => {
    const start = isoToDay("2026-07-29");
    const bill = makeBill({
      start,
      end: isoToDay("2026-10-28"),
      kwh: 7000,
      amountDue: 2000,
      kwhPerDayLastYear: 63.14,
      costPerDay: 21.74,
    });
    const model = buildModel(rawData(hourlyReadings(start, 92, 7000 / 92 / 1.03), [bill]));
    const [row] = billRows(model);
    expect(row!.days).toBe(92);
    expect(row!.kwhPerDay).toBeCloseTo(76.09, 2);
    expect(row!.changePct).toBeCloseTo(20.5, 0);
    expect(row!.match).toBeCloseTo(97, 0);
    expect(row!.amountDue).toBe(2000);
  });

  it("has no bill match when the monitor covered too little of the quarter", () => {
    const start = isoToDay("2026-07-29");
    const bill = makeBill({ start, end: start + 91, kwh: 7000, amountDue: 2000 });
    const model = buildModel(rawData(hourlyReadings(start, 10, 80), [bill]));
    expect(billRows(model)[0]!.match).toBeNull();
  });
});

describe("period boundaries", () => {
  it("keeps day windows aligned to local midnight", () => {
    expect(dayStart(isoToDay("2026-11-06"))).toBe(Date.UTC(2026, 10, 5, 13) / 1000);
    expect(TARIFF.usagePerKwh).toBeGreaterThan(0);
  });
});

describe("billSplit", () => {
  const start = isoToDay("2026-07-29");
  const end = start + 91;
  const days = end - start + 1;

  it("splits the amount due into three circuit rows that add up to 100% and to the amount due", () => {
    const bill = makeBill({ start, end, kwh: 7355, amountDue: 2000, credits: 400, creditsSource: "bill" });
    const model = buildModel(rawData(hourlyReadings(start, days, 80), [bill]));
    const rows = billSplit(model, bill)!.rows;
    expect(rows.map((row) => row.id).sort()).toEqual(["c1", "c2", "c3"]);
    expect(rows.reduce((sum, row) => sum + row.dollars, 0)).toBeCloseTo(2000, 2);
    expect(rows.reduce((sum, row) => sum + row.share, 0)).toBeCloseTo(1, 10);
  });

  it("orders the rows largest first", () => {
    const bill = makeBill({ start, end, kwh: 7355, amountDue: 2000 });
    const model = buildModel(rawData(hourlyReadings(start, days, 80), [bill]));
    const dollars = billSplit(model, bill)!.rows.map((row) => row.dollars);
    expect([...dollars].sort((a, b) => b - a)).toEqual(dollars);
  });

  it("prices a bill across a tariff change day by day", () => {
    const newTariff = { from: start + 30, usagePerKwh: 0.5, supplyPerDay: 1 };
    const bill = makeBill({ start, end, kwh: 7355, amountDue: 3000 });
    const model = buildModel(rawData(hourlyReadings(start, days, 80), [bill], [TARIFF, newTariff]));
    const rows = billSplit(model, bill)!.rows;
    expect(rows.reduce((sum, row) => sum + row.dollars, 0)).toBeCloseTo(3000, 2);
  });

  it("does not depend on credits, so unknown credits split the same way", () => {
    const known = makeBill({ start, end, kwh: 7355, amountDue: 2000, credits: 400, creditsSource: "bill" });
    const unknown = makeBill({ start, end, kwh: 7355, amountDue: 2000 });
    const readings = hourlyReadings(start, days, 80);
    const knownRows = billSplit(buildModel(rawData(readings, [known])), known)!.rows;
    const unknownRows = billSplit(buildModel(rawData(readings, [unknown])), unknown)!.rows;
    expect(unknownRows).toEqual(knownRows);
  });

  it("has no split when the monitor covered too little of the bill", () => {
    const bill = makeBill({ start, end, kwh: 7000, amountDue: 2000 });
    const model = buildModel(rawData(hourlyReadings(start, 10, 80), [bill]));
    expect(billSplit(model, bill)).toBeNull();
  });
});


describe("dayChannelCost", () => {
  const start = isoToDay("2026-07-29");
  const days = 92;

  it("sums to the house's $ on every day, and over a bill to its amount due", () => {
    const bill = makeBill({ start, end: start + days - 1, kwh: 7355, amountDue: 2000 });
    const model = buildModel(rawData(hourlyReadings(start, days, 80), [bill]));
    let overBill = 0;
    for (let day = start; day < start + days; day += 1) {
      const byChannel = CHANNELS.reduce((sum, id) => sum + dayChannelCost(model, day, id)!, 0);
      expect(byChannel).toBeCloseTo(dayChannelCost(model, day)!, 8);
      overBill += dayChannelCost(model, day)!;
    }
    expect(overBill).toBeCloseTo(2000, 2);
  });

  it("charges a day with no bill its supply, in proportion to usage", () => {
    const model = buildModel(rawData(hourlyReadings(start, 10, 80), []));
    expect(dayChannelCost(model, start)).toBeCloseTo(80 * 0.33 + 1, 6);
  });

  it("spreads supply by the circuit shares on a day with no usage, with no division by zero", () => {
    const model = buildModel(rawData(hourlyReadings(start, 10, 0), []));
    expect(dayChannelCost(model, start, "c1")).toBeCloseTo(1 / 3, 6);
    expect(dayChannelCost(model, start)).toBeCloseTo(1, 6);
  });

  it("has no $ for a day with no tariff on file", () => {
    const model = buildModel(rawData(hourlyReadings(start, 3, 80), [], [{ ...TARIFF, from: start + 1 }]));
    expect(dayChannelCost(model, start)).toBeNull();
  });
});

describe("billSplit on the same pricing", () => {
  it("splits a bill with no rates on file by kWh share and says so", () => {
    const start = isoToDay("2026-07-29");
    const bill = makeBill({ start, end: start + 9, kwh: 800, amountDue: 300 });
    const model = buildModel(rawData(hourlyReadings(start, 10, 80), [bill], [{ ...TARIFF, from: start + 100 }]));
    const split = billSplit(model, bill)!;
    expect(split.basis).toBe("kwh");
    expect(split.rows.reduce((sum, row) => sum + row.dollars, 0)).toBeCloseTo(300, 6);
  });
});
