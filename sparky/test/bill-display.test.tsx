import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Context } from "../src/app/data.tsx";
import { Bills } from "../src/app/screens/Bills.tsx";
import { History } from "../src/app/screens/History.tsx";
import { SettingsScreen } from "../src/app/screens/Settings.tsx";
import { buildModel, type Model } from "../src/domain/model.ts";
import { formatDay, isoToDay, type Day } from "../src/domain/time.ts";
import type { Bill } from "../src/domain/types.ts";
import { DEFAULT_SETTINGS, type Settings } from "../src/app/settings.ts";
import { withCheckedLines } from "../src/domain/bill-lines.ts";
import { fmtKwh } from "../src/app/format.ts";
import { hourlyReadings, makeBill, rawData, TARIFF } from "./helpers.ts";

const firstRate: Day = isoToDay("2025-06-27");
const billStart: Day = firstRate - 10;
const billEnd: Day = firstRate + 19;

const appState = (model: Model, settings: Settings = DEFAULT_SETTINGS) => ({
  model,
  now: Date.UTC(2025, 8, 1),
  today: firstRate + 40,
  online: true,
  settings,
  setSettings: () => undefined,
});

const render = (node: ReactElement, model: Model, settings?: Settings): string =>
  renderToStaticMarkup(<Context.Provider value={appState(model, settings)}>{node}</Context.Provider>);

const modelWith = (bills: Bill[]): Model =>
  buildModel(rawData(hourlyReadings(billStart, 30, 20), bills, [{ ...TARIFF, from: firstRate }]));

const linesBill = (lines?: Bill["lines"]): Bill => {
  const bill = makeBill({ start: firstRate, end: firstRate + 29, kwh: 600, amountDue: 150, id: "lined" });
  return lines === undefined ? bill : { ...bill, lines };
};

describe("a bill with no usage lines", () => {
  it("shows no Billed usage card when the bill has no lines", () => {
    const bill = linesBill();
    expect(render(<Bills billId={bill.id} />, modelWith([bill]))).not.toContain("Billed usage");
  });

  it("shows the Billed usage card when the bill has lines", () => {
    const bill = linesBill([
      { kind: "general", kwh: 400 },
      { kind: "off-peak", kwh: 200 },
    ]);
    expect(render(<Bills billId={bill.id} />, modelWith([bill]))).toContain("Billed usage");
  });
});

describe("History's $ sentence on a bill that starts before the first rate", () => {
  it("does not say days inside a bill add up to its amount due when days before the first rate are in view", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 800, amountDue: 300, id: "early" });
    const markup = render(<History />, modelWith([bill]));
    expect(markup).toContain("No rate on file before");
    expect(markup).not.toContain("Days inside a bill add up to its amount due");
  });

  it("still says it when every day in view has a rate", () => {
    const bill = makeBill({ start: firstRate, end: firstRate + 29, kwh: 600, amountDue: 150, id: "rated" });
    const fullyRated = buildModel(rawData(hourlyReadings(firstRate, 30, 20), [bill], [{ ...TARIFF, from: firstRate }]));
    expect(render(<History />, fullyRated)).toContain("Days inside a bill add up to its amount due");
  });
});

describe("a partly rated bill names its unrated days", () => {
  it("says which days have no rate instead of 'has no rates on file'", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 800, amountDue: 300, id: "early" });
    const markup = render(<Bills billId={bill.id} />, modelWith([bill]));
    expect(markup).not.toContain("This bill has no rates on file");
    expect(markup).toContain(`No rate on file for ${formatDay(billStart)} – ${formatDay(firstRate - 1)}`);
  });
});

describe("Settings circuit names are A to Z by the saved name", () => {
  it("orders the fields by the saved names, not by circuit id", () => {
    const settings: Settings = { ...DEFAULT_SETTINGS, labels: { c1: "Zebra", c2: "Apple", c3: "Mango" } };
    const markup = render(<SettingsScreen />, modelWith([]), settings);
    const apple = markup.indexOf('value="Apple"');
    const mango = markup.indexOf('value="Mango"');
    const zebra = markup.indexOf('value="Zebra"');
    expect(apple).toBeGreaterThan(-1);
    expect(apple).toBeLessThan(mango);
    expect(mango).toBeLessThan(zebra);
  });
});

describe("rendered screens never show 'Rest of house'", () => {
  it("renders Bills and History without the phrase", () => {
    const bill = linesBill([
      { kind: "general", kwh: 400 },
      { kind: "off-peak", kwh: 200 },
    ]);
    const model = modelWith([bill]);
    expect(render(<Bills billId={null} />, model)).not.toContain("Rest of house");
    expect(render(<Bills billId={bill.id} />, model)).not.toContain("Rest of house");
    expect(render(<History />, model)).not.toContain("Rest of house");
  });
});

describe("removing an uploaded bill", () => {
  it("offers to remove a bill the owner uploaded", () => {
    const uploaded = makeBill({ start: firstRate, end: firstRate + 29, kwh: 600, amountDue: 150, id: "upload-0123456789abcdef" });
    expect(render(<Bills billId={uploaded.id} />, modelWith([uploaded]))).toContain("Remove this bill");
  });

  it("does not offer to remove a bill from the stored dataset, which has no upload to remove", () => {
    const stored = linesBill();
    expect(render(<Bills billId={stored.id} />, modelWith([stored]))).not.toContain("Remove this bill");
  });
});

describe("History's $ sentence in a view that starts inside a partly rated bill", () => {
  it("does not say days inside a bill add up in a month view of a partly rated bill", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 800, amountDue: 300, id: "early" });
    const markup = render(<History startPreset="month" />, modelWith([bill]));
    expect(markup).not.toContain("Days inside a bill add up to its amount due");
  });
});

describe("Bills shows a bill's total when its lines fail the check", () => {
  it("keeps the Billed usage card with the total, and no lines, for a bill whose lines disagree", () => {
    const bill = linesBill([
      { kind: "general", kwh: 100 },
      { kind: "off-peak", kwh: 100 },
    ]);
    const [checked] = withCheckedLines([bill]).bills;
    const markup = render(<Bills billId={bill.id} />, modelWith([checked!]));
    expect(markup).toContain("Billed usage");
    expect(markup).toContain(`${fmtKwh(bill.kwh!, 2)} kWh`);
    expect(markup).not.toContain("General");
  });
});

describe("History's Previous button at the oldest bill", () => {
  const previousIsDisabled = (markup: string): boolean => /<button[^>]*\sdisabled=""[^>]*aria-label="Previous period"/.test(markup);

  it("is disabled when the data starts at the oldest bill, so nothing is earlier to show", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 800, amountDue: 300, id: "oldest" });
    const markup = render(<History />, modelWith([bill]));
    expect(previousIsDisabled(markup)).toBe(true);
  });

  it("is enabled when the data goes back before the oldest bill", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 800, amountDue: 300, id: "oldest" });
    const earlier = buildModel(rawData(hourlyReadings(billStart - 100, 130, 20), [bill], [{ ...TARIFF, from: firstRate }]));
    expect(previousIsDisabled(render(<History />, earlier))).toBe(false);
  });
});
