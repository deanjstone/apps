import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildModel, dayKwh, type Model } from "../src/domain/model.ts";
import {
  billSplit,
  circuitCards,
  dayChannelCost,
  historySeries,
  noRateNote,
  quarterToDate,
} from "../src/domain/metrics.ts";
import { dayShares } from "../src/domain/spread.ts";
import { dayStart, formatDay, isOffPeak, isoToDay, type Day } from "../src/domain/time.ts";
import type { Bill, Readings, Tariff } from "../src/domain/types.ts";
import { hourlyReadings, makeBill, rawData, TARIFF } from "./helpers.ts";

const TOU: Tariff = { ...TARIFF, usagePerKwh: 0.4, offPeakPerKwh: 0.2 };

/**
 * Readings where each circuit has its own time-of-day habit, so the peak and off-peak mix
 * differs by circuit: circuit 1 runs mostly off-peak, circuit 3 mostly at peak.
 */
const habitReadings = (firstDay: Day, days: number): Readings => {
  const readings: Readings = { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } };
  for (let day = firstDay; day < firstDay + days; day += 1) {
    for (let hour = 0; hour < 24; hour += 1) {
      const at = dayStart(day) + hour * 3600;
      const offPeak = isOffPeak(at);
      // A small wobble by hour keeps consecutive readings different, so none reads as a flat gap.
      const wobble = hour % 2 === 0 ? 1.05 : 0.95;
      readings.t.push(at);
      readings.dur.push(3600);
      readings.kwh.rest.push(0);
      readings.kwh.c1.push((offPeak ? 0.9 : 0.1) * wobble);
      readings.kwh.c2.push(0.5 * wobble);
      readings.kwh.c3.push((offPeak ? 0.1 : 0.9) * wobble);
    }
  }
  return readings;
};

const modelOf = (readings: Readings, bills: Bill[], tariffs: Tariff[] = [TOU]): Model =>
  buildModel(rawData(readings, bills, tariffs));

const firstDay = isoToDay("2026-10-01");
const billStart = firstDay;
const billEnd = firstDay + 29;

/** Habit readings with a monitor outage of repeated values over part of `day`, across every circuit. */
const outageDayReadings = (day: Day): Readings => {
  const readings = habitReadings(firstDay, 3);
  const first = readings.t.findIndex((at) => at >= dayStart(day) + 8 * 3600);
  for (let index = first; index < first + 8; index += 1) {
    readings.kwh.c1[index] = 0.25;
    readings.kwh.c2[index] = 0.25;
    readings.kwh.c3[index] = 0.25;
  }
  return readings;
};

describe("the house and its circuits add up", () => {
  it("makes the three circuits' $ add up to the house $ on a peak and off-peak tariff", () => {
    // The bill covers the outage, so the gap is filled from its kWh and the circuits take different shares of it.
    const bill = makeBill({ start: firstDay, end: firstDay + 2, kwh: 120, amountDue: 60 });
    const model = modelOf(outageDayReadings(firstDay + 1), [bill]);
    const day = firstDay + 1;
    const house = dayChannelCost(model, day);
    const circuits = (["c1", "c2", "c3"] as const).reduce((sum, id) => sum + (dayChannelCost(model, day, id) ?? 0), 0);
    expect(house).not.toBeNull();
    expect(circuits).toBeCloseTo(house!, 6);
  });

  it("keeps a bill's total at its amount due across its circuits", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 100, amountDue: 80 });
    const model = modelOf(habitReadings(firstDay, 30), [bill]);
    let total = 0;
    for (let day = billStart; day <= billEnd; day += 1) total += dayChannelCost(model, day) ?? 0;
    expect(total).toBeCloseTo(80, 6);
  });
});

describe("a part day is charged only its part", () => {
  it("charges a part of the supply charge for a part day, so History agrees with Home's $ so far", () => {
    const model = modelOf(habitReadings(firstDay, 2), [], [TARIFF]);
    const day = firstDay;
    const full = dayChannelCost(model, day) ?? 0;
    const part = dayChannelCost(model, day, undefined, 0.5) ?? 0;
    expect(full - part).toBeCloseTo(TARIFF.supplyPerDay * 0.5, 6);
  });
});

describe("a bill starting before the first tariff", () => {
  const tariffs = [{ ...TARIFF, from: firstDay + 28 }];
  const bill = makeBill({ start: billStart, end: billEnd, kwh: 1500, amountDue: 80 });

  it("charges each priced day only its own kWh share of the amount due", () => {
    const model = modelOf(habitReadings(firstDay, 30), [bill], tariffs);
    expect(dayChannelCost(model, firstDay)).toBeNull();
    let priced = 0;
    for (const day of [billEnd - 1, billEnd]) {
      const cost = dayChannelCost(model, day)!;
      expect(cost).toBeCloseTo((80 * dayKwh(model, day)) / 1500, 6);
      expect(dayChannelCost(model, day, "c1")).toBeCloseTo((80 * dayKwh(model, day, "c1")) / 1500, 6);
      priced += cost;
    }
    expect(priced).toBeLessThan(80);
  });

  it("never charges the priced days more than the amount due when the monitor reads above the bill", () => {
    const low = makeBill({ start: billStart, end: billEnd, kwh: 100, amountDue: 80 });
    const model = modelOf(habitReadings(firstDay, 30), [low], [{ ...TARIFF, from: firstDay + 1 }]);
    let priced = 0;
    for (let day = firstDay + 1; day <= billEnd; day += 1) priced += dayChannelCost(model, day)!;
    expect(priced).toBeLessThan(80);
  });

  it("splits that bill's circuits on kWh over the whole bill", () => {
    const model = modelOf(habitReadings(firstDay, 30), [bill], tariffs);
    const split = billSplit(model, bill)!;
    expect(split.basis).toBe("kwh");
    let c1 = 0;
    let house = 0;
    for (let day = billStart; day <= billEnd; day += 1) {
      c1 += dayKwh(model, day, "c1");
      house += dayKwh(model, day);
    }
    expect(split.rows.find((row) => row.id === "c1")!.share).toBeCloseTo(c1 / house, 6);
  });
});

describe("outage readings stay out of the day's shares", () => {
  it("ignores repeated outage values when it works out the circuit shares", () => {
    const readings = habitReadings(firstDay, 1);
    // The first six hours of circuit 1 repeat one outage value; the rest of the day is normal.
    const outage = { ...readings, kwh: { ...readings.kwh, c1: readings.kwh.c1.map((value, index) => (index < 6 ? 5 : value)) } };
    const missing = readings.t.map((_, index) => index < 6);
    const withGap = dayShares(outage, firstDay, firstDay, missing).get(firstDay)!;
    const withoutOutageRows = dayShares(readings, firstDay, firstDay, readings.t.map(() => false)).get(firstDay)!;
    const restOfDay = {
      t: readings.t.slice(6),
      dur: readings.dur.slice(6),
      kwh: {
        rest: readings.kwh.rest.slice(6),
        c1: readings.kwh.c1.slice(6),
        c2: readings.kwh.c2.slice(6),
        c3: readings.kwh.c3.slice(6),
      },
    };
    const expected = dayShares(restOfDay, firstDay, firstDay).get(firstDay)!;
    expect(withGap.c1).toBeCloseTo(expected.c1, 6);
    expect(withGap.c1).not.toBeCloseTo(withoutOutageRows.c1, 3);
  });
});

describe("shown figures add up", () => {
  it("gives each bill's circuit cents and percentages that add up to the amount due", () => {
    const bill = makeBill({ start: billStart, end: billEnd, kwh: 100, amountDue: 10.01 });
    const model = modelOf(habitReadings(firstDay, 30), [bill]);
    const split = billSplit(model, bill)!;
    expect(split.rows.reduce((sum, row) => sum + row.cents, 0)).toBe(1001);
    expect(split.rows.reduce((sum, row) => sum + row.percent, 0)).toBe(100);
  });

  it("gives the Home and Circuits shares as whole percents that total 100", () => {
    const model = modelOf(habitReadings(firstDay, 30), []);
    const quarter = { start: firstDay, end: billEnd };
    const toDate = quarterToDate(model, quarter);
    expect(toDate.channels.reduce((sum, channel) => sum + channel.percent, 0)).toBe(100);
    expect(circuitCards(model, quarter).reduce((sum, card) => sum + card.percent, 0)).toBe(100);
  });
});

describe("the sums across periods, a gap, DST and the last year", () => {
  it("adds a week's days to the week's point and a month's days to the month", () => {
    const model = modelOf(habitReadings(firstDay, 60), []);
    const week = historySeries(model, "week", { start: firstDay, end: firstDay + 6 }, "kwh");
    const dayTotal = week.points.reduce((sum, point) => sum + (point.value ?? 0), 0);
    expect(week.total).toBeCloseTo(dayTotal, 6);
    const month = historySeries(model, "month", { start: firstDay, end: billEnd }, "kwh");
    expect(month.points.reduce((sum, point) => sum + (point.value ?? 0), 0)).toBeCloseTo(month.total!, 6);
  });

  it("adds the hours of a day to the day's total", () => {
    const model = modelOf(habitReadings(firstDay, 2), []);
    const hours = historySeries(model, "day", { start: firstDay, end: firstDay }, "kwh");
    const dayKwhTotal = dayKwh(model, firstDay);
    expect(hours.points.reduce((sum, point) => sum + (point.value ?? 0), 0)).toBeCloseTo(dayKwhTotal, 6);
  });

  it("gives a last-year comparison in $ and not only in kWh", () => {
    const model = modelOf(concatYears(firstDay), []);
    const series = historySeries(model, "month", { start: firstDay, end: billEnd }, "cost");
    expect(series.lastYearTotal).not.toBeNull();
  });

  it.each([
    ["2026-10-04", 23],
    ["2026-04-05", 25],
  ])("shows the daylight-saving day %s as %i hours that add up to the day", (iso, hours) => {
    const dst = isoToDay(iso);
    const readings: Readings = { t: [], dur: [], kwh: { rest: [], c1: [], c2: [], c3: [] } };
    for (let at = dayStart(dst - 1), index = 0; at < dayStart(dst + 2); at += 3600, index += 1) {
      const wobble = index % 2 === 0 ? 1.05 : 0.95;
      readings.t.push(at);
      readings.dur.push(3600);
      readings.kwh.rest.push(0);
      readings.kwh.c1.push(0.6 * wobble);
      readings.kwh.c2.push(0.3 * wobble);
      readings.kwh.c3.push(0.1 * wobble);
    }
    const model = modelOf(readings, [], [TARIFF]);
    for (const metric of ["kwh", "cost"] as const) {
      const series = historySeries(model, "day", { start: dst, end: dst }, metric);
      expect(series.points).toHaveLength(hours);
      expect(series.points.every((point) => point.kind === "ok")).toBe(true);
      const sum = series.points.reduce((total, point) => total + point.value!, 0);
      expect(sum).toBeCloseTo(series.total!, 6);
    }
  });

  it("keeps circuit kWh summing to the house across a gap", () => {
    const readings = hourlyReadings(firstDay, 4, 20, [firstDay + 1]);
    const model = modelOf(readings, []);
    const quarter = { start: firstDay, end: firstDay + 3 };
    const toDate = quarterToDate(model, quarter);
    expect(toDate.channels.reduce((sum, channel) => sum + channel.kwh, 0)).toBeCloseTo(toDate.kwh, 6);
  });

});

/** Two years of readings so a last-year comparison has data: `firstDay` and the year before. */
const concatYears = (day: Day): Readings => {
  const earlier = habitReadings(day - 365, 60);
  const later = habitReadings(day, 30);
  return {
    t: [...earlier.t, ...later.t],
    dur: [...earlier.dur, ...later.dur],
    kwh: {
      rest: [...earlier.kwh.rest, ...later.kwh.rest],
      c1: [...earlier.kwh.c1, ...later.kwh.c1],
      c2: [...earlier.kwh.c2, ...later.kwh.c2],
      c3: [...earlier.kwh.c3, ...later.kwh.c3],
    },
  };
};

describe("the projected-bill asterisk stays on its line", () => {
  it("joins the asterisk to the word before it with a no-break space", () => {
    const home = readFileSync(new URL("../src/app/screens/Home.tsx", import.meta.url), "utf8");
    expect(home).toContain("&nbsp;*");
    expect(home).not.toContain("<sup> *</sup>");
  });
});

describe("History opens on $ and says when no rate is on file", () => {
  it("says it once, with the date taken from the tariffs", () => {
    const source = readFileSync(new URL("../src/app/screens/History.tsx", import.meta.url), "utf8");
    expect(source).not.toContain("27 Jun 2025");
  });

  it("says in words that days before the first rate have no $", () => {
    const model = modelOf(habitReadings(firstDay, 30), [], [{ ...TARIFF, from: firstDay + 10 }]);
    expect(noRateNote(model, { start: firstDay, end: firstDay + 5 })).toBe(
      `No rate on file before ${formatDay(firstDay + 10)}, so those days have no $ figure.`,
    );
    expect(noRateNote(model, { start: firstDay + 10, end: firstDay + 20 })).toBeNull();
  });
});
