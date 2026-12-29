// @vitest-environment happy-dom
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Context } from "../src/app/data.tsx";
import { Bills } from "../src/app/screens/Bills.tsx";
import { Circuits } from "../src/app/screens/Circuits.tsx";
import { buildModel, type Model } from "../src/domain/model.ts";
import { isoToDay, type Day } from "../src/domain/time.ts";
import { DEFAULT_SETTINGS } from "../src/app/settings.ts";
import { hourlyReadings, makeBill, rawData, TARIFF } from "./helpers.ts";

const REMOVED = "rest of the house";
const firstRate: Day = isoToDay("2025-06-27");
const early: Day = firstRate - 40;

const byCost = makeBill({ start: firstRate, end: firstRate + 29, kwh: 600, amountDue: 2469.13, id: "by-cost" });
const unrated = makeBill({ start: early, end: early + 29, kwh: 600, amountDue: 150.01, id: "unrated" });
const partlyRated = makeBill({ start: firstRate - 10, end: firstRate, kwh: 200, amountDue: 80, id: "partly" });

const model: Model = buildModel(
  rawData(hourlyReadings(early, 100, 20), [unrated, partlyRated, { ...byCost, start: firstRate + 1, end: firstRate + 29 }], [
    { ...TARIFF, from: firstRate },
  ]),
);

const render = (node: ReactElement, using: Model = model): HTMLElement => {
  const container = document.createElement("div");
  container.innerHTML = renderToStaticMarkup(
    <Context.Provider
      value={{ model: using, now: Date.UTC(2025, 8, 1), today: firstRate + 40, online: true, settings: DEFAULT_SETTINGS, setSettings: () => undefined }}
    >
      {node}
    </Context.Provider>,
  );
  return container;
};

const FIGURE = /^\$([\d,]+\.\d{2}) · \d+%$/;
const cents = (figure: string): number => Math.round(Number(FIGURE.exec(figure)![1]!.replaceAll(",", "")) * 100);

/** Each circuit's lines under its name on one bill's list card. */
const listLines = (billId: string): string[][] => {
  const card = render(<Bills billId={null} />).querySelector(`a[href$="${billId}"]`)!;
  return [...card.querySelectorAll("dl.grid-cols-3 > div")].map((column) => [...column.querySelectorAll("dd")].map((item) => item.textContent!));
};

const detailFigures = (billId: string): string[] =>
  [...render(<Bills billId={billId} />).querySelectorAll('section[aria-labelledby="money-heading"] li > span:first-child > span:last-child')].map(
    (item) => item.textContent!,
  );

describe("bill pages drop the rest-of-the-house sentence", () => {
  it.each([
    ["by-cost", "Split by usage cost. Includes the supply charge and your discount."],
    ["unrated", "Split by kWh. This bill has no rates on file."],
    ["partly", "so the whole bill is split by kWh."],
  ])("keeps the rest of the %s note", (id, kept) => {
    const text = render(<Bills billId={id} />).textContent!;
    expect(text).toContain(kept);
    expect(text).not.toContain(REMOVED);
  });

  it("is gone from Circuits, which keeps its period line", () => {
    const text = render(<Circuits circuit={null} />).textContent!;
    expect(text).toContain("against the same days last year.");
    expect(text).not.toContain(REMOVED);
  });
});

describe("Bills list cards show each circuit's dollars above its percentage", () => {
  it.each([
    ["by-cost", 246913],
    ["unrated", 15001],
    ["partly", 8000],
  ])("%s: matches the bill page and adds up to the bill", (id, total) => {
    const columns = listLines(id);
    expect(columns).toHaveLength(3);
    for (const lines of columns) expect(lines).toEqual([expect.stringMatching(/^\$[\d,]+\.\d{2}$/), expect.stringMatching(/^\d+%$/)]);
    const figures = columns.map((lines) => lines.join(" · "));
    for (const figure of figures) expect(figure).toMatch(FIGURE);
    expect(figures).toEqual(detailFigures(id));
    expect(figures.reduce((sum, figure) => sum + cents(figure), 0)).toBe(total);
  });

  it("shows no figures on a bill the monitor did not cover", () => {
    const uncovered = buildModel(rawData(hourlyReadings(firstRate, 2, 20), [byCost], [{ ...TARIFF, from: firstRate }]));
    const list = render(<Bills billId={null} />, uncovered);
    expect(list.textContent).toContain("The monitor covered too little");
    expect(list.querySelector("dl.grid-cols-3 dd")?.textContent ?? "").not.toContain("·");
  });
});
