import { dayOf, type Day } from "./time.ts";
import { CIRCUITS, zeroChannels, type ChannelValues, type Period, type Readings } from "./types.ts";

/** Days back to borrow circuit shares from when a day's circuits read zero. */
export const SHARE_LOOKBACK_DAYS = 30;

const circuitTotal = (values: ChannelValues): number => CIRCUITS.reduce((sum, id) => sum + values[id], 0);

/**
 * Each circuit's share of the day's circuit usage. Readings flagged missing (a monitor outage's
 * repeated values) are left out. A day whose circuits read zero borrows the shares of the days
 * before it (up to SHARE_LOOKBACK_DAYS); with none of those, of the rest of its bill period, or of
 * the nearest measured days when it is in no bill. Thirds only when nothing was ever measured.
 */
export const dayShares = (
  readings: Readings,
  firstDay: Day,
  lastDay: Day,
  missing: boolean[] = [],
  bills: Period[] = [],
): Map<Day, ChannelValues> => {
  const totals = new Map<Day, ChannelValues>();
  for (let index = 0; index < readings.t.length; index += 1) {
    if (missing[index]) continue;
    const day = dayOf(readings.t[index]!);
    const total = totals.get(day) ?? zeroChannels();
    for (const id of CIRCUITS) total[id] += readings.kwh[id][index]!;
    totals.set(day, total);
  }
  const measured = [...totals.keys()].filter((day) => circuitTotal(totals.get(day)!) > 0);
  const sumOf = (days: Day[]): ChannelValues => {
    const sum = zeroChannels();
    for (const day of days) {
      const values = totals.get(day);
      if (values) for (const id of CIRCUITS) sum[id] += values[id];
    }
    return sum;
  };
  const fallback = (day: Day): ChannelValues => {
    const bill = bills.find((candidate) => day >= candidate.start && day <= candidate.end);
    const inBill = bill ? measured.filter((other) => other >= bill.start && other <= bill.end) : [];
    if (inBill.length > 0) return sumOf(inBill);
    const distance = Math.min(...measured.map((other) => Math.abs(other - day)));
    return sumOf(measured.filter((other) => Math.abs(other - day) === distance));
  };
  const shares = new Map<Day, ChannelValues>();
  for (let day = firstDay; day <= lastDay; day += 1) {
    const own = totals.get(day);
    if (own && circuitTotal(own) > 0) {
      shares.set(day, sharesOf(own));
      continue;
    }
    let borrowed = sumOf(Array.from({ length: SHARE_LOOKBACK_DAYS }, (_, index) => day - index - 1));
    if (circuitTotal(borrowed) <= 0) borrowed = fallback(day);
    shares.set(day, circuitTotal(borrowed) > 0 ? sharesOf(borrowed) : { rest: 0, c1: 1 / 3, c2: 1 / 3, c3: 1 / 3 });
  }
  return shares;
};

const sharesOf = (values: ChannelValues): ChannelValues => {
  const total = circuitTotal(values);
  const shares = zeroChannels();
  for (const id of CIRCUITS) shares[id] = values[id] / total;
  return shares;
};

/**
 * The main clamp ("rest") spread over the three circuits, once, when the model is built. Each
 * reading's rest kWh goes to the circuits in proportion to the day's shares. Rest comes back as
 * zero, so the three circuits add up to the house total. The raw readings are not changed.
 */
export const spreadRest = (readings: Readings, shares: Map<Day, ChannelValues>): Readings => {
  const kwh = {
    rest: readings.kwh.rest.map(() => 0),
    c1: [...readings.kwh.c1],
    c2: [...readings.kwh.c2],
    c3: [...readings.kwh.c3],
  };
  for (let index = 0; index < readings.t.length; index += 1) {
    const rest = readings.kwh.rest[index]!;
    if (rest === 0) continue;
    const share = shares.get(dayOf(readings.t[index]!));
    if (!share) continue;
    for (const id of CIRCUITS) kwh[id][index] = kwh[id][index]! + rest * share[id];
  }
  return { ...readings, kwh };
};
