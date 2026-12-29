import { describe, expect, it } from "vitest";
import { billLinesProblem, LINE_TOLERANCE_KWH, withCheckedLines } from "../src/domain/bill-lines.ts";
import { formatDay, isoToDay } from "../src/domain/time.ts";
import { makeBill } from "./helpers.ts";

const base = { start: isoToDay("2026-06-26"), end: isoToDay("2026-09-25"), amountDue: 300 };

describe("billed usage lines", () => {
  it("passes a flat bill with no lines", () => {
    const bill = makeBill({ ...base, id: "flat", kwh: 800 });
    expect(billLinesProblem(bill)).toBeNull();
  });

  it("passes a peak and off-peak bill whose lines add up to the total", () => {
    const bill = makeBill({
      ...base,
      id: "peak-offpeak",
      kwh: 800,
      lines: [
        { kind: "peak", kwh: 500 },
        { kind: "off-peak", kwh: 300 },
      ],
    });
    expect(billLinesProblem(bill)).toBeNull();
  });

  it("passes a bill with all three lines, each with the dates it covers", () => {
    const bill = makeBill({
      ...base,
      id: "three-lines",
      kwh: 900,
      lines: [
        { kind: "general", kwh: 300, start: isoToDay("2026-06-26"), end: isoToDay("2026-08-31") },
        { kind: "peak", kwh: 400, start: isoToDay("2026-09-01"), end: isoToDay("2026-09-25") },
        { kind: "off-peak", kwh: 200, start: isoToDay("2026-09-01"), end: isoToDay("2026-09-25") },
      ],
    });
    expect(billLinesProblem(bill)).toBeNull();
  });

  it("passes a bill with an empty list of lines the same as no lines", () => {
    const bill = makeBill({ ...base, id: "no-lines", kwh: 800, lines: [] });
    expect(billLinesProblem(bill)).toBeNull();
  });

  it("allows 0.01 kWh of rounding between the lines and the total", () => {
    const bill = makeBill({
      ...base,
      id: "rounding",
      kwh: 800,
      lines: [
        { kind: "peak", kwh: 500.004 },
        { kind: "off-peak", kwh: 300.005 },
      ],
    });
    expect(LINE_TOLERANCE_KWH).toBe(0.01);
    expect(billLinesProblem(bill)).toBeNull();
  });

  it("fails lines that do not add up, and names the bill", () => {
    const bill = makeBill({
      ...base,
      id: "first-2026-06-26",
      kwh: 800,
      lines: [
        { kind: "peak", kwh: 500 },
        { kind: "off-peak", kwh: 250 },
      ],
    });
    const problem = billLinesProblem(bill);
    expect(problem).toContain(formatDay(base.start));
    expect(problem).toContain(formatDay(base.end));
    expect(problem).not.toContain("first-2026-06-26");
    expect(problem).toContain("750");
    expect(problem).toContain("800");
  });
});

describe("the live app's check of billed usage lines", () => {
  it("keeps every bill as it is when all of their lines add up", () => {
    const good = makeBill({ ...base, id: "good", kwh: 600, lines: [{ kind: "general", kwh: 600 }] });
    expect(withCheckedLines([good])).toEqual({ bills: [good], notice: null });
  });

  it("drops the lines of a bill whose lines fail the check, keeps its total, and says so", () => {
    const bad = makeBill({ ...base, id: "bad", kwh: 600, lines: [{ kind: "general", kwh: 100 }] });
    const result = withCheckedLines([bad]);
    expect(result.bills[0]).toEqual({ ...bad, lines: undefined, linesRejected: true });
    expect(result.bills[0]?.kwh).toBe(600);
    expect(result.notice).toContain(formatDay(bad.start));
    expect(result.notice).not.toContain("bad");
    expect(result.notice).not.toContain("stored data");
  });
});
