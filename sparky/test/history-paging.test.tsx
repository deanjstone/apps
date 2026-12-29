// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Context } from "../src/app/data.tsx";
import { History } from "../src/app/screens/History.tsx";
import { DEFAULT_SETTINGS } from "../src/app/settings.ts";
import { buildModel, type Model } from "../src/domain/model.ts";
import { dayParts, formatDay, isoToDay } from "../src/domain/time.ts";
import type { Bill } from "../src/domain/types.ts";
import { hourlyReadings, makeBill, rawData, TARIFF } from "./helpers.ts";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const firstReading = isoToDay("2024-11-10");
const today = isoToDay("2025-09-15");

const bill = (from: string, to: string): Bill =>
  makeBill({ start: isoToDay(from), end: isoToDay(to), kwh: 600, amountDue: 150, id: from });

const modelWith = (bills: Bill[]): Model =>
  buildModel(rawData(hourlyReadings(firstReading, today - firstReading + 1, 20), bills, [{ ...TARIFF, from: firstReading }]));

const label = (from: string, to: string): string => {
  const start = isoToDay(from);
  const end = isoToDay(to);
  return `${formatDay(start, dayParts(start).year !== dayParts(end).year)} – ${formatDay(end)}`;
};

let unmount = () => {};
afterEach(() => unmount());

const mount = (model: Model) => {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const state = {
    model,
    now: Date.UTC(2025, 8, 15, 12),
    today,
    online: true,
    settings: DEFAULT_SETTINGS,
    setSettings: () => undefined,
  };
  act(() => root.render(<Context.Provider value={state}><History /></Context.Provider>));
  unmount = () => {
    act(() => root.unmount());
    container.remove();
  };
  const button = (name: string): HTMLButtonElement =>
    [...container.querySelectorAll("button")].find((item) => (item.getAttribute("aria-label") ?? item.textContent) === name)!;
  const view = () => container.querySelector('p[aria-live="polite"]')!.textContent;
  const click = (name: string) => act(() => button(name).click());
  /** Clicks until the button is disabled, returning every view seen; a click that changes nothing fails. */
  const walk = (name: "Previous period" | "Next period"): string[] => {
    const seen = [view()];
    while (!button(name).disabled) {
      click(name);
      expect(view()).not.toBe(seen.at(-1));
      seen.push(view());
      expect(seen.length).toBeLessThan(30);
    }
    return seen;
  };
  return { click, view, walk };
};

const expectWalk = (model: Model, expected: string[]) => {
  const screen = mount(model);
  const back = screen.walk("Previous period");
  expect(back).toEqual(expected);
  expect(screen.walk("Next period")).toEqual(expected.toReversed());
};

describe("History's Bill period stepping", () => {
  const oneBill = [bill("2025-05-01", "2025-07-27")];
  const views = [
    label("2025-07-28", "2025-10-26"),
    label("2025-05-01", "2025-07-27"),
    label("2025-01-30", "2025-04-30"),
    label("2024-11-10", "2025-01-29"),
  ];

  it("walks every day of data once, back and forward", () => {
    expectWalk(modelWith(oneBill), views);
  });

  it("shows the same window after Day on a date before the oldest bill", () => {
    const screen = mount(modelWith(oneBill));
    screen.click("Previous period");
    screen.click("Previous period");
    screen.click("Day");
    screen.click("Previous period");
    screen.click("Bill period");
    expect(screen.view()).toBe(views[2]);
    expect(screen.walk("Next period")).toEqual([views[2], views[1], views[0]]);
  });

  it("steps by calendar quarter with no bills, from the first reading", () => {
    expectWalk(modelWith([]), [
      label("2025-07-01", "2025-09-30"),
      label("2025-04-01", "2025-06-30"),
      label("2025-01-01", "2025-03-31"),
      label("2024-11-10", "2024-12-31"),
    ]);
  });

  it("covers the days between two bills without overlapping either", () => {
    expectWalk(modelWith([bill("2025-01-01", "2025-03-31"), ...oneBill]), [
      views[0]!,
      views[1]!,
      label("2025-04-01", "2025-04-30"),
      label("2025-01-01", "2025-03-31"),
      label("2024-11-10", "2024-12-31"),
    ]);
  });
});
