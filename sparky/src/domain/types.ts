import type { Day } from "./time.ts";

/**
 * The four metered channels. Their clamps are disjoint:
 * house total = rest of house + circuits 1–3. `rest` is the Emporia Mains_A clamp.
 */
export const CHANNELS = ["rest", "c1", "c2", "c3"] as const;
export type ChannelId = (typeof CHANNELS)[number];
export const CIRCUITS = ["c1", "c2", "c3"] as const;
export type CircuitId = (typeof CIRCUITS)[number];

export type ChannelValues = Record<ChannelId, number>;

export const zeroChannels = (): ChannelValues => ({ rest: 0, c1: 0, c2: 0, c3: 0 });

/** Metered usage as parallel columns, sorted by `t`. One row is one interval of energy. */
export interface Readings {
  /** Interval start, epoch seconds (UTC). */
  t: number[];
  /** Interval length in seconds. */
  dur: number[];
  /** Energy in kWh per interval. */
  kwh: Record<ChannelId, number[]>;
}

/** A kWh line as printed on a bill: general, peak or off-peak. */
export type BillLineKind = "general" | "peak" | "off-peak";

/** One kWh line on a bill. `start` and `end` (Sydney dates, inclusive) are set where the line covers only part of the bill. */
export interface BillLine {
  kind: BillLineKind;
  kwh: number;
  start?: Day;
  end?: Day;
}

/** A Bill: one retailer bill for a bill quarter (a month with the second retailer). Periods are Sydney dates, inclusive. */
export interface Bill {
  id: string;
  start: Day;
  end: Day;
  /** Amount due, incl. GST and net of credits. */
  amountDue: number;
  /** Billed usage over the whole period: the bill's total kWh, which its lines add up to. Null where not entered. */
  kwh: number | null;
  /** The total the gap estimate uses, where the total shown is withheld because its lines disagree with it. */
  estimateKwh?: number | null;
  /** The kWh lines as printed on the bill, when they are known. Absent on a bill that has only its total. */
  lines?: BillLine[];
  /** Set when the bill's kWh lines did not add up to its total, so its lines were dropped and its total kept. */
  linesRejected?: boolean;
  /** Same time last year, kWh/day, as printed on the bill. */
  kwhPerDayLastYear: number | null;
  /** Average cost per day as printed on the bill. */
  costPerDay: number;
  /** Rebates and other amounts taken off the bill; null where unknown. */
  credits: number | null;
  creditsSource: "bill" | "derived" | null;
  /** Calendar months in the retailer's billing cycle, where it bills by the month. */
  cycleMonths?: number;
  /** Where the figures came from (inbox email id, or the PDF). */
  source: string;
}

/** A Tariff in force from `from` until the next one starts. Incl. GST. */
export interface Tariff {
  from: Day;
  usagePerKwh: number;
  supplyPerDay: number;
  /** Rate 9am–5pm Monday to Friday, Sydney time; absent on a flat tariff. */
  offPeakPerKwh?: number;
}

export interface RawData {
  readings: Readings;
  bills: Bill[];
  tariffs: Tariff[];
}

export interface Period {
  start: Day;
  end: Day;
}
