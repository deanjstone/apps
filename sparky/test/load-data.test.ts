import { describe, expect, it } from "vitest";
import { billFromUpload, collectPages, combineSeedWithUploads, type IngestedLoad } from "../src/app/load-data.ts";
import type { Bill, Readings } from "../src/domain/types.ts";

const seed: { label: string; readings: Readings; bills: Bill[] } = {
  label: "seed",
  readings: { t: [3600], dur: [3600], kwh: { rest: [2], c1: [3], c2: [4], c3: [5] } },
  bills: [],
};

describe("collectPages", () => {
  it("reads every page in order and joins them", async () => {
    const pages = new Map<string | null, { readings: { t: number[]; dur: number[]; kwh: Record<"rest" | "c1" | "c2" | "c3", number[]> }; next: string | null }>([
      [null, { readings: { t: [0], dur: [900], kwh: { rest: [1], c1: [1], c2: [1], c3: [1] } }, next: "2026-01-01T00:00:00.000Z" }],
      ["2026-01-01T00:00:00.000Z", { readings: { t: [900, 1800], dur: [900, 900], kwh: { rest: [2, 3], c1: [2, 3], c2: [2, 3], c3: [2, 3] } }, next: null }],
    ]);
    const joined = await collectPages(async (after) => ({ ...pages.get(after)!, bills: [] }));
    expect(joined.readings.t).toEqual([0, 900, 1800]);
    expect(joined.readings.kwh.rest).toEqual([1, 2, 3]);
  });
});

describe("combineSeedWithUploads", () => {
  it("lays the uploads over the seed when they loaded", () => {
    const ingested: IngestedLoad = { kind: "readings", bills: [], readings: { t: [0], dur: [3600], kwh: { rest: [9], c1: [null], c2: [null], c3: [null] } } };
    const { data, notice } = combineSeedWithUploads(seed, ingested);
    expect(notice).toBeNull();
    expect(data.readings.kwh.rest).toEqual([9, 2]);
    expect(data.label).toBe("seed");
  });

  it("keeps the stored dataset and says the uploads could not be loaded", () => {
    const { data, notice } = combineSeedWithUploads(seed, { kind: "error", message: "Uploaded readings could not be loaded." });
    expect(data).toBe(seed);
    expect(notice).toBe("Uploaded readings could not be loaded.");
  });

  it("keeps the seed with no notice when no database is set up", () => {
    const { data, notice } = combineSeedWithUploads(seed, { kind: "none" });
    expect(data).toBe(seed);
    expect(notice).toBeNull();
  });
});

describe("uploaded bills", () => {
  const upload = { id: "upload-0123456789abcdef", period_start: "2026-11-01", period_end: "2026-11-30", amount_cents: 12345, file_name: "invented-bill.pdf" };

  it("reach the bills the app shows, with the amount and the period", () => {
    const ingested: IngestedLoad = { kind: "readings", readings: { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } }, bills: [upload] };
    const { data } = combineSeedWithUploads(seed, ingested);
    expect(data.bills).toHaveLength(1);
    expect(data.bills[0]).toMatchObject({ id: upload.id, amountDue: 123.45, source: "invented-bill.pdf" });
    expect(data.bills[0]!.end - data.bills[0]!.start).toBe(29);
  });

  it("derive the cost per day from the amount over the days of the period", () => {
    const bill = billFromUpload(upload);
    expect(bill.costPerDay).toBeCloseTo(123.45 / 30);
    expect(bill.kwh).toBeNull();
  });

  it("show the kWh typed in from the bill, line by line", () => {
    const bill = billFromUpload({ ...upload, kwh: 300, peak_kwh: 240, off_peak_kwh: 60, general_kwh: null });
    expect(bill.kwh).toBe(300);
    expect(bill.lines).toEqual([{ kind: "peak", kwh: 240 }, { kind: "off-peak", kwh: 60 }]);
  });

  it("replace a held bill for the same period, keeping the figures the upload lacks", () => {
    const held: Bill = { ...billFromUpload(upload), id: "held", kwh: 280, credits: 5, creditsSource: "bill" };
    const { data } = combineSeedWithUploads({ ...seed, bills: [held] }, { kind: "readings", readings: { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } }, bills: [upload] });
    expect(data.bills).toEqual([expect.objectContaining({ id: upload.id, kwh: 280, credits: 5 })]);
  });

  it("show no total when typed lines, sent without one, disagree with the held total", () => {
    const held: Bill = { ...billFromUpload(upload), id: "held", kwh: 280 };
    const { data } = combineSeedWithUploads({ ...seed, bills: [held] }, { kind: "readings", readings: { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } }, bills: [{ ...upload, peak_kwh: 100 }] });
    expect(data.bills[0]!.kwh).toBeNull();
    expect(data.bills[0]!.lines).toEqual([{ kind: "peak", kwh: 100 }]);
    expect(data.bills[0]!.estimateKwh).toBe(280);
  });
});
