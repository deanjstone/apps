import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { billLinesProblem } from "../src/domain/bill-lines.ts";
import { billRows, historySeries, projectBill, quarterToDate } from "../src/domain/metrics.ts";
import { buildModel, periodKwh } from "../src/domain/model.ts";
import { billQuarterAt } from "../src/domain/periods.ts";
import { decodeSeed, type SeedFile } from "../src/domain/seed.ts";
import { dayOf, isoToDay } from "../src/domain/time.ts";

/** The backfilled data, the way the screens load it. */
const seed = JSON.parse(readFileSync(new URL("../public/seed/dataset.json", import.meta.url), "utf8")) as SeedFile;
const model = buildModel(decodeSeed(seed));

describe("the backfilled data", () => {
  it("covers 6 Oct 2024 to 13 Nov 2026", () => {
    expect(model.firstDay).toBe(isoToDay("2024-10-06"));
    expect(model.lastDay).toBe(isoToDay("2026-11-13"));
  });

  it("finds the Feb–Apr 2026 monitor gap by its repeated values", () => {
    const outage = model.gaps.find((gap) => gap.end - gap.start > 60 * 86400);
    expect(outage).toBeDefined();
    expect(dayOf(outage!.start)).toBe(isoToDay("2026-02-07"));
    expect(dayOf(outage!.end - 1)).toBe(isoToDay("2026-04-11"));
  });

  it("draws that gap as a hatched band on History, never as zero", () => {
    const series = historySeries(model, "custom", { start: isoToDay("2026-01-25"), end: isoToDay("2026-04-26") }, "kwh");
    const march = series.points.find((point) => point.start === isoToDay("2026-03-06"))!;
    expect(march).toMatchObject({ kind: "gap", value: null });
  });

  it("includes the gap estimate so quarter totals land on the bill, within the monitor's own error", () => {
    for (const bill of model.bills) {
      const total = periodKwh(model, { start: bill.start, end: bill.end });
      expect(Math.abs(total - bill.kwh!) / bill.kwh!).toBeLessThan(0.06);
    }
  });

  it("keeps the gap estimate out of the readings", () => {
    const gapQuarter = model.bills.find((bill) => bill.id === "first-2025-12-27")!;
    const row = billRows(model).find((candidate) => candidate.bill === gapQuarter)!;
    expect(row.gapDays).toBeGreaterThan(40);
    expect(row.estimateKwh).toBeGreaterThan(row.meteredKwh);
  });

  it("agrees with the bill summaries for closed quarters", () => {
    for (const row of billRows(model)) {
      const closed = billQuarterAt(row.bill.start, model.bills)!;
      expect(projectBill(model, closed)!.amount).toBe(row.bill.amountDue);
    }
  });

  it("matches the monitor to the bills within 6% in every bill", () => {
    for (const row of billRows(model)) expect(row.match).toBeGreaterThan(94);
    expect(model.bills).toHaveLength(8);
  });

  it("prices a billed quarter at the bill, credits spread over its days", () => {
    const sixth = model.bills.find((bill) => bill.id === "first-2026-06-26")!;
    const series = historySeries(model, "quarter", { start: sixth.start, end: sixth.end }, "cost");
    expect(Math.abs(series.total! - sixth.amountDue) / sixth.amountDue).toBeLessThan(0.05);
  });

  it("has the second retailer's month in progress with data to 13 Nov 2026", () => {
    const quarter = billQuarterAt(dayOf(model.dataEnd - 1), model.bills)!;
    expect(quarter.start).toBe(isoToDay("2026-11-11"));
    expect(quarter.end).toBe(isoToDay("2026-12-10"));
    const toDate = quarterToDate(model, quarter);
    expect(toDate.elapsedDays).toBeGreaterThan(2);
    expect(toDate.lastYearKwh).not.toBeNull();
    expect(projectBill(model, quarter)!.billed).toBe(false);
  });

  it("has every bill's kWh lines add up to its total", () => {
    for (const bill of model.bills) expect(billLinesProblem(bill)).toBeNull();
  });

  it("has peak, off-peak and general lines on the bill that changed plan", () => {
    const changed = model.bills.find((bill) => bill.id === "second-2026-10-12")!;
    expect(changed.lines!.map((line) => line.kind)).toEqual(["general", "peak", "off-peak"]);
    expect(changed.lines![1]).toMatchObject({ start: isoToDay("2026-11-08"), end: isoToDay("2026-11-10") });
    expect(model.bills.filter((bill) => bill.lines === undefined).length).toBe(model.bills.length - 1);
  });

  it("has no $ before the rates on file", () => {
    const series = historySeries(model, "custom", { start: isoToDay("2024-11-27"), end: isoToDay("2024-12-01") }, "cost");
    expect(series.total).toBeNull();
    expect(series.points.every((point) => point.value === null)).toBe(true);
  });
});
