import { detectGaps, type Gap } from "./gaps.ts";
import { dayShares, spreadRest } from "./spread.ts";
import { dayLengthSec, dayOf, dayStart, isOffPeak, type Day } from "./time.ts";
import {
  CHANNELS,
  zeroChannels,
  type Bill,
  type ChannelId,
  type ChannelValues,
  type Period,
  type RawData,
  type Tariff,
} from "./types.ts";

export interface DayStat {
  day: Day;
  /** Each circuit's share of the day's usage, where the main clamp is spread. Sums to 1. */
  share: ChannelValues;
  /** kWh the monitor measured, gaps excluded. */
  metered: ChannelValues;
  /** The part of `metered` used in off-peak hours. */
  offPeak: ChannelValues;
  /** kWh filled into the monitor gap from the covering bill. Never drawn as a reading. */
  estimate: ChannelValues;
  /** Seconds of readings that count. */
  coveredSec: number;
  /** Seconds inside the data range with no usable reading. */
  missingSec: number;
}

export interface Model {
  bills: Bill[];
  tariffs: Tariff[];
  gaps: Gap[];
  /** Per-row flag from gap detection, parallel to the readings. */
  missing: boolean[];
  days: Map<Day, DayStat>;
  readings: RawData["readings"];
  /** First and last instant the monitor has rows for (end exclusive). */
  dataStart: number;
  dataEnd: number;
  firstDay: Day;
  lastDay: Day;
}

const sumChannels = (values: ChannelValues): number => CHANNELS.reduce((total, channel) => total + values[channel], 0);

export const buildModel = (raw: RawData): Model => {
  const { gaps, missing } = detectGaps(raw.readings);
  const count = raw.readings.t.length;
  const days = new Map<Day, DayStat>();
  const dataStart = raw.readings.t[0] ?? 0;
  const dataEnd = count > 0 ? raw.readings.t[count - 1]! + raw.readings.dur[count - 1]! : 0;
  const firstDay = dayOf(dataStart);
  const lastDay = dayOf(dataEnd - 1);
  const shares = dayShares(raw.readings, firstDay, lastDay, missing, raw.bills);
  const readings = spreadRest(raw.readings, shares);

  for (let day = firstDay; day <= lastDay; day += 1) {
    days.set(day, {
      day,
      share: shares.get(day)!,
      metered: zeroChannels(),
      offPeak: zeroChannels(),
      estimate: zeroChannels(),
      coveredSec: 0,
      missingSec: 0,
    });
  }
  for (let index = 0; index < count; index += 1) {
    if (missing[index]) continue;
    const stat = days.get(dayOf(readings.t[index]!))!;
    const offPeak = isOffPeak(readings.t[index]!);
    for (const channel of CHANNELS) {
      stat.metered[channel] += readings.kwh[channel][index]!;
      if (offPeak) stat.offPeak[channel] += readings.kwh[channel][index]!;
    }
    stat.coveredSec += readings.dur[index]!;
  }
  for (const stat of days.values()) {
    const inRange = Math.min(dayStart(stat.day + 1), dataEnd) - Math.max(dayStart(stat.day), dataStart);
    stat.missingSec = Math.max(0, inRange - stat.coveredSec);
  }

  const bills = [...raw.bills].sort((a, b) => a.start - b.start);
  for (const bill of bills) fillEstimate(days, bill);

  return {
    bills,
    tariffs: [...raw.tariffs].sort((a, b) => a.from - b.from),
    gaps,
    missing,
    days,
    readings,
    dataStart,
    dataEnd,
    firstDay,
    lastDay,
  };
};

/**
 * A gap estimate is the bill's own average usage for the missing time: billed kWh over
 * the bill's seconds, split across the channels by their share of what the monitor did
 * measure in that bill quarter. It is never stored as a reading.
 */
const fillEstimate = (days: Map<Day, DayStat>, bill: Bill): void => {
  let billSec = 0;
  let missingSec = 0;
  const metered = zeroChannels();
  const covered: DayStat[] = [];
  for (let day = bill.start; day <= bill.end; day += 1) {
    billSec += dayLengthSec(day);
    const stat = days.get(day);
    if (!stat) continue;
    covered.push(stat);
    missingSec += stat.missingSec;
    for (const channel of CHANNELS) metered[channel] += stat.metered[channel];
  }
  const meteredTotal = sumChannels(metered);
  const billKwh = bill.estimateKwh ?? bill.kwh;
  if (billKwh === null || missingSec === 0 || meteredTotal === 0) return;
  for (const stat of covered) {
    for (const channel of CHANNELS) {
      const share = metered[channel] / meteredTotal;
      stat.estimate[channel] = (billKwh * share * stat.missingSec) / billSec;
    }
  }
};

export const dayKwh = (model: Model, day: Day, channel?: ChannelId): number => {
  const stat = model.days.get(day);
  if (!stat) return 0;
  return channel ? stat.metered[channel] + stat.estimate[channel] : sumChannels(stat.metered) + sumChannels(stat.estimate);
};

export const periodKwh = (model: Model, period: Period, channel?: ChannelId): number => {
  let total = 0;
  for (let day = period.start; day <= period.end; day += 1) total += dayKwh(model, day, channel);
  return total;
};

export const tariffAt = (tariffs: Tariff[], day: Day): Tariff | null => {
  let found: Tariff | null = null;
  for (const tariff of tariffs) if (tariff.from <= day && (!found || tariff.from > found.from)) found = tariff;
  return found;
};

/**
 * $ per kWh for one day: the flat rate, or the peak and off-peak rates weighted by when the
 * monitor saw the usage. A day with no readings is priced at peak.
 */
export const usageRate = (model: Model, tariff: Tariff, day: Day, channel?: ChannelId): number => {
  const stat = model.days.get(day);
  if (tariff.offPeakPerKwh === undefined || !stat) return tariff.usagePerKwh;
  const ids: readonly ChannelId[] = channel ? [channel] : CHANNELS;
  const metered = ids.reduce((total, id) => total + stat.metered[id], 0);
  if (metered === 0) return tariff.usagePerKwh;
  const share = ids.reduce((total, id) => total + stat.offPeak[id], 0) / metered;
  return tariff.usagePerKwh - (tariff.usagePerKwh - tariff.offPeakPerKwh) * share;
};

export const billAt = (model: Model, day: Day): Bill | null =>
  model.bills.find((bill) => day >= bill.start && day <= bill.end) ?? null;

export interface DayCost {
  usage: number;
  supply: number;
  /** Credits spread evenly over the billed quarter's days; a positive amount taken off. */
  credit: number;
  total: number;
}

/**
 * $ for one day: kWh at the tariff in force that day, plus the supply charge, less the
 * day's share of the bill's credits. `fraction` scales the day's fixed charges for a
 * day only partly elapsed. Null where no tariff is on file for the date.
 */
export const dayCost = (model: Model, day: Day, fraction = 1): DayCost | null => {
  const tariff = tariffAt(model.tariffs, day);
  if (!tariff) return null;
  const usage = dayKwh(model, day) * usageRate(model, tariff, day);
  const supply = tariff.supplyPerDay * fraction;
  const bill = billAt(model, day);
  const credit = bill && bill.credits !== null ? (bill.credits / (bill.end - bill.start + 1)) * fraction : 0;
  return { usage, supply, credit, total: usage + supply - credit };
};

/** Null when any metered day in the period has no tariff on file. */
export const periodCost = (model: Model, period: Period): number | null => {
  let total = 0;
  let any = false;
  for (let day = period.start; day <= period.end; day += 1) {
    if (!model.days.has(day)) continue;
    const cost = dayCost(model, day);
    if (!cost) return null;
    total += cost.total;
    any = true;
  }
  return any ? total : null;
};
