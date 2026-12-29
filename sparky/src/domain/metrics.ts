import {
  billAt,
  dayKwh,
  periodKwh,
  tariffAt,
  usageRate,
  type Model,
} from "./model.ts";
import { percentChange, periodDays, samePeriodLastYear, type Preset } from "./periods.ts";
import { addYears, dayLengthSec, dayOf, dayStart, formatDay, formatWeekday, isOffPeak, type Day } from "./time.ts";
import { largestRemainder } from "./round.ts";
import { CHANNELS, CIRCUITS, zeroChannels, type Bill, type ChannelId, type CircuitId, type Period } from "./types.ts";

const SECONDS_PER_DAY = 86400;

/** At least this share of a day missing makes the day a monitor gap on a chart. */
const GAP_DAY_SHARE = 0.5;
/** A last-year comparison needs at least this share of the last-year days measured. */
const MIN_LAST_YEAR_COVERAGE = 0.9;
/** A bill match needs the monitor to have covered at least this share of the quarter. */
const MIN_MATCH_COVERAGE = 0.25;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Usage $ for a circuit, or the whole house with no channel: the three circuits added up, each
 * kWh at its own rate, so the house never disagrees with its circuits. Null with no tariff.
 */
const usageCost = (model: Model, day: Day, channel?: ChannelId): number | null => {
  const tariff = tariffAt(model.tariffs, day);
  if (!tariff) return null;
  if (channel !== undefined) return dayKwh(model, day, channel) * usageRate(model, tariff, day, channel);
  return CIRCUITS.reduce((sum, id) => sum + dayKwh(model, day, id) * usageRate(model, tariff, day, id), 0);
};

/** The usage $ over a whole bill. Only for a bill with a rate on every day. */
const billUsageCost = (model: Model, bill: Bill): number => {
  let total = 0;
  for (let day = bill.start; day <= bill.end; day += 1) total += usageCost(model, day) ?? 0;
  return total;
};

/** True when some day of the bill is before the first tariff. Tariffs only have a start, so the first day tells. */
const hasUnratedDay = (model: Model, bill: Bill): boolean => tariffAt(model.tariffs, bill.start) === null;

/** The days of a bill with no rate on file, from its start to its last unrated day; null when all are rated. */
export const unratedSpan = (model: Model, bill: Bill): Period | null => {
  let last: Day | null = null;
  for (let day = bill.start; day <= bill.end; day += 1) {
    if (tariffAt(model.tariffs, day) === null) last = day;
  }
  return last === null ? null : { start: bill.start, end: last };
};

/** True when a bill overlapping the period has a day with no rate on file. */
export const hasPartlyRatedBill = (model: Model, period: Period): boolean =>
  model.bills.some((bill) => bill.start <= period.end && bill.end >= period.start && unratedSpan(model, bill) !== null);

/**
 * The kWh a partly rated bill's amount due is shared over: the billed kWh, or the monitor's kWh for
 * the bill's days where that is higher, so the priced days never take more than their own part.
 */
const wholeBillKwh = (model: Model, bill: Bill): number =>
  Math.max(bill.kwh ?? 0, periodKwh(model, { start: bill.start, end: bill.end }));

/** Each circuit's $ over one day, using the circuit's own rates. The house is the three circuits added up. */
const circuitDayCost = (model: Model, day: Day, channel: ChannelId, fraction: number): number | null => {
  const tariff = tariffAt(model.tariffs, day);
  const usage = usageCost(model, day, channel);
  const houseUsage = usageCost(model, day) ?? 0;
  if (!tariff || usage === null) return null;
  const bill = billAt(model, day);
  if (bill && hasUnratedDay(model, bill)) {
    const kwh = wholeBillKwh(model, bill);
    return kwh > 0 ? (bill.amountDue * dayKwh(model, day, channel)) / kwh : 0;
  }
  if (bill) {
    const billUsage = billUsageCost(model, bill);
    if (billUsage > 0) return usage * (bill.amountDue / billUsage);
    return (bill.amountDue / (bill.end - bill.start + 1)) * (model.days.get(day)?.share[channel] ?? 0);
  }
  return houseUsage > 0
    ? usage * ((houseUsage + tariff.supplyPerDay * fraction) / houseUsage)
    : tariff.supplyPerDay * fraction * (model.days.get(day)?.share[channel] ?? 0);
};

/**
 * $ for a channel (or the whole house) on one day, before credits, using one rule for History
 * and the Bills split. The house is the three circuits added up, so the circuits always agree
 * with it. A day inside a bill takes the bill's amount due in proportion to usage cost, or
 * in proportion to kWh where the bill starts before the first tariff. A day
 * with no bill yet adds its supply charge in proportion to usage cost, and `fraction` scales that
 * supply charge for a part day. Null where no tariff is on file.
 */
export const dayChannelCost = (model: Model, day: Day, channel?: ChannelId, fraction = 1): number | null => {
  if (channel !== undefined) return circuitDayCost(model, day, channel, fraction);
  let total = 0;
  for (const id of CIRCUITS) {
    const cost = circuitDayCost(model, day, id, fraction);
    if (cost === null) return null;
    total += cost;
  }
  return total;
};

/** The share of a day's usage cost that its $ comes to, for pricing a part of the day. Null with no tariff. */
const dayFactor = (model: Model, day: Day, channel?: ChannelId, fraction = 1): number | null => {
  const usage = usageCost(model, day, channel);
  const cost = dayChannelCost(model, day, channel, fraction);
  if (usage === null || cost === null) return null;
  return usage > 0 ? cost / usage : 0;
};

// ---------------------------------------------------------------- quarter to date

export interface ChannelShare {
  id: CircuitId;
  kwh: number;
  kwhPerDay: number;
  /** Percent of the house total. */
  share: number;
  /** `share` in whole percent, largest remainders, so the circuits add up to 100. */
  percent: number;
}

export interface QuarterToDate {
  quarter: Period;
  /** Days elapsed to the last reading, a part day counting as a part. */
  elapsedDays: number;
  kwh: number;
  kwhPerDay: number;
  /** Gross $ so far, before credits. Null where no tariff is on file. */
  cost: number | null;
  lastYearPeriod: Period;
  /** Usage over the same elapsed days last year; null where last year was not measured. */
  lastYearKwh: number | null;
  changePct: number | null;
  /** Circuit order, not sorted by size. */
  channels: ChannelShare[];
}

const dayFraction = (model: Model, quarter: Period, day: Day): number => {
  const end = Math.min(model.dataEnd, dayStart(quarter.end + 1));
  return clamp01((end - dayStart(day)) / dayLengthSec(day));
};

export const elapsedDays = (model: Model, quarter: Period): number => {
  let total = 0;
  for (let day = quarter.start; day <= quarter.end; day += 1) total += dayFraction(model, quarter, day);
  return total;
};

/** Usage over `days` elapsed days from `start`; the last day counts in proportion. */
const cumulativeKwh = (model: Model, start: Day, days: number, channel?: ChannelId): number | null => {
  if (!model.days.has(start)) return null;
  const whole = Math.floor(days);
  let total = 0;
  for (let offset = 0; offset < whole; offset += 1) total += dayKwh(model, start + offset, channel);
  total += (days - whole) * dayKwh(model, start + whole, channel);
  return total;
};

export const quarterToDate = (model: Model, quarter: Period): QuarterToDate => {
  const elapsed = elapsedDays(model, quarter);
  const last = Math.min(quarter.end, dayOf(Math.max(model.dataStart, model.dataEnd - 1)));
  const perChannel = Object.fromEntries(CIRCUITS.map((id) => [id, 0])) as Record<CircuitId, number>;
  let cost: number | null = 0;
  for (let day = quarter.start; day <= last && elapsed > 0; day += 1) {
    for (const id of CIRCUITS) perChannel[id] += dayKwh(model, day, id);
    const priced = dayChannelCost(model, day, undefined, dayFraction(model, quarter, day));
    cost = cost !== null && priced !== null ? cost + priced : null;
  }
  const kwh = CIRCUITS.reduce((sum, id) => sum + perChannel[id], 0);
  const lastYearPeriod = samePeriodLastYear(quarter);
  const lastYearKwh = elapsed > 0 ? cumulativeKwh(model, lastYearPeriod.start, elapsed) : null;
  const percents = largestRemainder(
    CIRCUITS.map((id) => (kwh > 0 ? (perChannel[id] / kwh) * 100 : 0)),
    kwh > 0 ? 100 : 0,
  );
  const channels = CIRCUITS.map((id, index) => ({
    id,
    kwh: perChannel[id],
    kwhPerDay: elapsed > 0 ? perChannel[id] / elapsed : 0,
    share: kwh > 0 ? (perChannel[id] / kwh) * 100 : 0,
    percent: percents[index]!,
  }));
  return {
    quarter,
    elapsedDays: elapsed,
    kwh,
    kwhPerDay: elapsed > 0 ? kwh / elapsed : 0,
    cost: elapsed > 0 ? cost : null,
    lastYearPeriod,
    lastYearKwh,
    changePct: lastYearKwh === null ? null : percentChange(kwh, lastYearKwh),
    channels,
  };
};

// ---------------------------------------------------------------- projected bill

export interface Projection {
  /** Dollars due, incl. GST. */
  amount: number;
  kwh: number;
  days: number;
  elapsedDays: number;
  /** True when the quarter has its bill, so `amount` is the bill's amount due. */
  billed: boolean;
}

/**
 * The projected bill: usage so far spread over the whole quarter at the tariff now in
 * force, plus supply. It is before any discount, and does not take off the previous
 * bill's credits. For a quarter that already has its bill it is that bill's amount due,
 * so closed quarters agree with the Bills tab to the cent.
 */
export const projectBill = (model: Model, quarter: Period): Projection | null => {
  const days = periodDays(quarter);
  const bill = model.bills.find((candidate) => candidate.start === quarter.start && candidate.end === quarter.end);
  const toDate = quarterToDate(model, quarter);
  if (bill) {
    return {
      amount: bill.amountDue,
      kwh: bill.kwh ?? toDate.kwh,
      days,
      elapsedDays: toDate.elapsedDays,
      billed: true,
    };
  }
  if (toDate.elapsedDays <= 0) return null;
  const tariff = tariffAt(model.tariffs, Math.min(model.lastDay, quarter.end));
  if (!tariff) return null;
  const kwh = toDate.kwhPerDay * days;
  // On a peak/off-peak tariff the quarter so far sets the mix for the whole of it.
  let weighted = 0;
  let seen = 0;
  for (let day = quarter.start; day <= Math.min(quarter.end, model.lastDay); day += 1) {
    const used = dayKwh(model, day);
    weighted += used * usageRate(model, tariff, day);
    seen += used;
  }
  const rate = seen > 0 ? weighted / seen : tariff.usagePerKwh;
  return {
    amount: kwh * rate + days * tariff.supplyPerDay,
    kwh,
    days,
    elapsedDays: toDate.elapsedDays,
    billed: false,
  };
};

// ---------------------------------------------------------------- history

export type Metric = "kwh" | "cost";
export type Granularity = "hour" | "day" | "week" | "month";
export type PointKind = "ok" | "gap" | "none";

export interface SeriesPoint {
  label: string;
  kind: PointKind;
  /** Null for a gap or missing data: never zero. */
  value: number | null;
  /** The same bucket a year earlier. */
  lastYear: number | null;
  start: Day;
  end: Day;
  hour?: number;
}

export interface Series {
  granularity: Granularity;
  unit: "kWh" | "$";
  points: SeriesPoint[];
  /** Includes the gap estimate. */
  total: number | null;
  lastYearTotal: number | null;
  changePct: number | null;
}

const granularityFor = (days: number): Granularity => (days <= 1 ? "hour" : days <= 100 ? "day" : days <= 200 ? "week" : "month");

const isGapDay = (model: Model, day: Day): boolean => {
  const stat = model.days.get(day);
  if (!stat) return false;
  const seen = stat.missingSec + stat.coveredSec;
  return seen > 0 && stat.missingSec / seen >= GAP_DAY_SHARE;
};

interface BucketValue {
  kind: PointKind;
  value: number | null;
}

const lowerBound = (values: number[], target: number): number => {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (values[middle]! < target) low = middle + 1;
    else high = middle;
  }
  return low;
};

const hourValue = (model: Model, day: Day, hour: number, metric: Metric, channel?: ChannelId): BucketValue => {
  const from = dayStart(day) + hour * 3600;
  const to = from + 3600;
  if (to <= model.dataStart || from >= model.dataEnd) return { kind: "none", value: null };
  const { readings, missing } = model;
  let kwh = 0;
  let rows = 0;
  let anyMissing = false;
  for (let index = lowerBound(readings.t, from); index < readings.t.length && readings.t[index]! < to; index += 1) {
    rows += 1;
    if (missing[index]) anyMissing = true;
    for (const id of channel ? [channel] : CHANNELS) kwh += readings.kwh[id][index]!;
  }
  if (rows === 0 || anyMissing) return { kind: "gap", value: null };
  if (metric === "kwh") return { kind: "ok", value: kwh };
  const tariff = tariffAt(model.tariffs, day);
  const rate = tariff && (isOffPeak(from) ? (tariff.offPeakPerKwh ?? tariff.usagePerKwh) : tariff.usagePerKwh);
  const factor = dayFactor(model, day, channel, elapsedShare(model, day));
  return rate && factor !== null ? { kind: "ok", value: kwh * rate * factor } : { kind: "none", value: null };
};

const rangeValue = (model: Model, start: Day, end: Day, metric: Metric, channel?: ChannelId): BucketValue => {
  let measured = 0;
  let gapDays = 0;
  let value = 0;
  let priced = true;
  for (let day = start; day <= end; day += 1) {
    if (!model.days.has(day)) continue;
    measured += 1;
    if (isGapDay(model, day)) gapDays += 1;
    if (metric === "kwh") value += dayKwh(model, day, channel);
    else {
      const cost = dayChannelCost(model, day, channel, elapsedShare(model, day));
      if (cost === null) priced = false;
      else value += cost;
    }
  }
  if (measured === 0) return { kind: "none", value: null };
  if (gapDays === measured) return { kind: "gap", value: null };
  if (!priced) return { kind: "none", value: null };
  return { kind: "ok", value };
};

const bucketsOf = (period: Period, granularity: Granularity): Array<Pick<SeriesPoint, "start" | "end" | "hour" | "label">> => {
  if (granularity === "hour") {
    const hours = Math.round(dayLengthSec(period.start) / 3600);
    return Array.from({ length: hours }, (_, hour) => ({
      start: period.start,
      end: period.start,
      hour,
      label: `${String(hour).padStart(2, "0")}:00`,
    }));
  }
  const buckets: Array<Pick<SeriesPoint, "start" | "end" | "hour" | "label">> = [];
  let start = period.start;
  while (start <= period.end) {
    let end: Day;
    if (granularity === "day") end = start;
    else if (granularity === "week") end = Math.min(period.end, start + 6);
    else {
      const { year, month } = { year: new Date(start * 86400000).getUTCFullYear(), month: new Date(start * 86400000).getUTCMonth() };
      end = Math.min(period.end, Date.UTC(year, month + 1, 1) / 86400000 - 1);
    }
    buckets.push({
      start,
      end,
      label: granularity === "day" ? `${formatWeekday(start)} ${formatDay(start, false)}` : formatDay(start, false),
    });
    start = end + 1;
  }
  return buckets;
};

/** Share of `day` that the data covers: 1 for a full day, a part for the day the data stops in, 0 after. */
const elapsedShare = (model: Model, day: Day): number =>
  clamp01((model.dataEnd - dayStart(day)) / dayLengthSec(day));

/**
 * Total over a period. `weight(offset)` says how much of the day at that offset counts, so a
 * last-year total can be cut to the same elapsed time as this year's.
 */
const totalFor = (
  model: Model,
  period: Period,
  metric: Metric,
  channel: ChannelId | undefined,
  weight: (offset: number) => number = () => 1,
): number | null => {
  let total = 0;
  let any = false;
  for (let day = period.start; day <= period.end; day += 1) {
    const share = weight(day - period.start);
    if (share <= 0 || !model.days.has(day)) continue;
    const value = metric === "kwh" ? dayKwh(model, day, channel) : dayChannelCost(model, day, channel, elapsedShare(model, day));
    if (value === null) return null;
    total += value * share;
    any = true;
  }
  return any ? total : null;
};

/**
 * A chart series for a period: one point per hour, day, week or month, a ghost value
 * from the same bucket last year, and totals that include the gap estimate. Gaps are
 * `kind: "gap"` with no value, so a chart can hatch them; they are never zero.
 */
export const historySeries = (
  model: Model,
  _preset: Preset,
  period: Period,
  metric: Metric,
  channel?: ChannelId,
): Series => {
  const granularity = granularityFor(periodDays(period));
  const points = bucketsOf(period, granularity).map((bucket): SeriesPoint => {
    const current =
      bucket.hour !== undefined
        ? hourValue(model, bucket.start, bucket.hour, metric, channel)
        : rangeValue(model, bucket.start, bucket.end, metric, channel);
    const previous =
      bucket.hour !== undefined
        ? hourValue(model, addYears(bucket.start, -1), bucket.hour, metric, channel)
        : rangeValue(model, addYears(bucket.start, -1), addYears(bucket.end, -1), metric, channel);
    return { ...bucket, kind: current.kind, value: current.value, lastYear: previous.kind === "ok" ? previous.value : null };
  });
  const lastYearPeriod = samePeriodLastYear(period);
  // Only the elapsed part of this period counts, on both sides: a year to date is compared
  // with the same days last year, and today so far with the same hours of that day.
  const elapsed = (offset: number) => elapsedShare(model, period.start + offset);
  const total = totalFor(model, period, metric, channel);
  const offsets = Array.from({ length: periodDays(period) }, (_, offset) => offset).filter((offset) => elapsed(offset) > 0);
  const lastYearCovered =
    offsets.length > 0 &&
    offsets.filter((offset) => model.days.has(lastYearPeriod.start + offset)).length / offsets.length >= MIN_LAST_YEAR_COVERAGE;
  const lastYearTotal = lastYearCovered ? totalFor(model, lastYearPeriod, metric, channel, elapsed) : null;
  return {
    granularity,
    unit: metric === "kwh" ? "kWh" : "$",
    points,
    total,
    lastYearTotal,
    changePct: total === null || lastYearTotal === null ? null : percentChange(total, lastYearTotal),
  };
};

// ---------------------------------------------------------------- circuits

export interface CircuitCard {
  id: CircuitId;
  kwhPerDay: number;
  share: number;
  /** `share` in whole percent that add up to 100 across the circuits. */
  percent: number;
  changePct: number | null;
  /** Daily kWh for the last 30 days of data; null where the monitor was out. */
  spark: Array<number | null>;
}

export const SPARK_DAYS = 30;

export const circuitCards = (model: Model, quarter: Period): CircuitCard[] => {
  const toDate = quarterToDate(model, quarter);
  return [...CIRCUITS].map((id) => {
    const share = toDate.channels.find((channel) => channel.id === id)!;
    const lastYearKwh =
      toDate.elapsedDays > 0 ? cumulativeKwh(model, toDate.lastYearPeriod.start, toDate.elapsedDays, id) : null;
    const spark = Array.from({ length: SPARK_DAYS }, (_, index): number | null => {
      const day = model.lastDay - (SPARK_DAYS - 1 - index);
      return model.days.has(day) && !isGapDay(model, day) ? dayKwh(model, day, id) : null;
    });
    return {
      id,
      kwhPerDay: share.kwhPerDay,
      share: share.share,
      percent: share.percent,
      changePct: lastYearKwh === null ? null : percentChange(share.kwh, lastYearKwh),
      spark,
    };
  });
};

// ---------------------------------------------------------------- bills

export interface BillRow {
  bill: Bill;
  days: number;
  amountDue: number;
  /** Billed kWh a day; null where the bill's kWh was not entered. */
  kwhPerDay: number | null;
  costPerDay: number;
  changePct: number | null;
  /** How closely the monitor agrees with the bill, in percent; null if it covered too little or no kWh was entered. */
  match: number | null;
  meteredKwh: number;
  estimateKwh: number;
  gapDays: number;
}

export const billRow = (model: Model, bill: Bill): BillRow => {
  const days = bill.end - bill.start + 1;
  let meteredKwh = 0;
  let estimateKwh = 0;
  let coveredSec = 0;
  let billSec = 0;
  let gapDays = 0;
  for (let day = bill.start; day <= bill.end; day += 1) {
    billSec += dayLengthSec(day);
    const stat = model.days.get(day);
    if (!stat) continue;
    if (isGapDay(model, day)) gapDays += 1;
    coveredSec += stat.coveredSec;
    for (const id of CHANNELS) {
      meteredKwh += stat.metered[id];
      estimateKwh += stat.estimate[id];
    }
  }
  const kwhPerDay = bill.kwh === null ? null : bill.kwh / days;
  let match: number | null = null;
  if (kwhPerDay !== null && coveredSec / billSec >= MIN_MATCH_COVERAGE) {
    const monitorPerDay = meteredKwh / (coveredSec / SECONDS_PER_DAY);
    match = Math.max(0, 100 - (Math.abs(monitorPerDay - kwhPerDay) / kwhPerDay) * 100);
  }
  return {
    bill,
    days,
    amountDue: bill.amountDue,
    kwhPerDay,
    costPerDay: bill.costPerDay,
    changePct: kwhPerDay === null ? null : percentChange(kwhPerDay, bill.kwhPerDayLastYear),
    match,
    meteredKwh,
    estimateKwh,
    gapDays,
  };
};

export const billRows = (model: Model): BillRow[] => model.bills.map((bill) => billRow(model, bill));

export { billAt };

// ---------------------------------------------------------------- where the money went

export interface BillSplitRow {
  id: CircuitId;
  /** Dollars, incl. GST and net of the discount: this part of the bill's amount due. */
  dollars: number;
  /** Share of the bill's amount due, 0 to 1. The rows add up to 1. */
  share: number;
  /** `dollars` in whole cents: the rows add up to the amount due to the cent. */
  cents: number;
  /** `share` in whole percent: the rows add up to 100. */
  percent: number;
}

export interface BillSplit {
  /** In circuit order (circuit 1 to 3), not sorted: the screens sort by the name shown. */
  rows: BillSplitRow[];
  /** "cost": shares of usage cost. "kwh": shares of kWh, where the bill has no rates on file. */
  basis: "cost" | "kwh";
}

/**
 * How a bill's amount due splits across circuits 1 to 3. Each circuit takes
 * the same $ that History shows for it over the bill's days (`dayChannelCost`), so the two
 * agree. A bill with no rates on file splits by kWh share. Null where the monitor covered too
 * little of the bill, or nothing was used.
 */
export const billSplit = (model: Model, bill: Bill): BillSplit | null => {
  let coveredSec = 0;
  let billSec = 0;
  const costs = zeroChannels();
  const kwhs = zeroChannels();
  for (let day = bill.start; day <= bill.end; day += 1) {
    billSec += dayLengthSec(day);
    const stat = model.days.get(day);
    if (stat) coveredSec += stat.coveredSec;
    for (const id of CIRCUITS) {
      kwhs[id] += dayKwh(model, day, id);
      costs[id] += dayChannelCost(model, day, id) ?? 0;
    }
  }
  if (coveredSec / billSec < MIN_MATCH_COVERAGE) return null;
  // A bill with any unrated day splits on kWh for the whole bill, not on the $ of its few rated days.
  const priced = !hasUnratedDay(model, bill) && CIRCUITS.some((id) => costs[id] > 0);
  const basis = priced ? "cost" : "kwh";
  const weights = priced ? costs : kwhs;
  const total = CIRCUITS.reduce((sum, id) => sum + weights[id], 0);
  if (total <= 0) return null;
  const centsShown = largestRemainder(
    CIRCUITS.map((id) => bill.amountDue * 100 * (weights[id] / total)),
    Math.round(bill.amountDue * 100),
  );
  const percentsShown = largestRemainder(
    CIRCUITS.map((id) => (weights[id] / total) * 100),
    100,
  );
  const rows = CIRCUITS.map((id, index) => ({
    id,
    dollars: bill.amountDue * (weights[id] / total),
    share: weights[id] / total,
    cents: centsShown[index]!,
    percent: percentsShown[index]!,
  }));
  return { rows, basis };
};

// ---------------------------------------------------------------- no rate on file

/**
 * Words for a period that starts before the first tariff: its days have no $ figure. Null when
 * every day of the period has a rate, or when there is no tariff at all.
 */
export const noRateNote = (model: Model, period: Period): string | null => {
  const first = model.tariffs[0];
  if (!first || period.start >= first.from) return null;
  return `No rate on file before ${formatDay(first.from)}, so those days have no $ figure.`;
};
