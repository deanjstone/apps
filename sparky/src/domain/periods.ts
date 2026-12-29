import { addMonths, addYears, dayParts, type Day, weekday } from "./time.ts";
import type { Bill, Period } from "./types.ts";

export type Preset = "day" | "week" | "month" | "quarter" | "year" | "custom";

/** A bill quarter that has no bill yet is taken to be this long (the bills run 89–92 days). */
export const QUARTER_DAYS = 91;

export const periodDays = (period: Period): number => period.end - period.start + 1;

/**
 * The bill quarter holding `day`: the bill whose period covers it, or, past the last
 * bill, the quarter in progress projected forward in 91-day steps (or the last bill's
 * monthly cycle). Null before the
 * first bill.
 */
export const billQuarterAt = (day: Day, bills: Bill[]): Period | null => {
  const sorted = [...bills].sort((a, b) => a.start - b.start);
  const covering = sorted.find((bill) => day >= bill.start && day <= bill.end);
  if (covering) return { start: covering.start, end: covering.end };
  const last = sorted[sorted.length - 1];
  if (!last || day <= last.end) return null;
  let start = last.end + 1;
  if (last.cycleMonths) {
    while (addMonths(start, last.cycleMonths) <= day) start = addMonths(start, last.cycleMonths);
    return { start, end: addMonths(start, last.cycleMonths) - 1 };
  }
  while (start + QUARTER_DAYS - 1 < day) start += QUARTER_DAYS;
  return { start, end: start + QUARTER_DAYS - 1 };
};

export const samePeriodLastYear = (period: Period): Period => ({
  start: addYears(period.start, -1),
  end: addYears(period.end, -1),
});

/** Percentage change against last year; null when there is nothing to compare with. */
export const percentChange = (current: number, previous: number | null | undefined): number | null =>
  previous === null || previous === undefined || previous === 0
    ? null
    : ((current - previous) / previous) * 100;

export const customRange = (a: Day, b: Day): Period => ({ start: Math.min(a, b), end: Math.max(a, b) });

const monthPeriod = (anchor: Day): Period => {
  const { year, month } = dayParts(anchor);
  const start = Date.UTC(year, month - 1, 1) / 86400000;
  return { start, end: addMonths(start, 1) - 1 };
};

const calendarQuarter = (anchor: Day): Period => {
  const { year, month } = dayParts(anchor);
  const first = Math.floor((month - 1) / 3) * 3 + 1;
  const start = Date.UTC(year, first - 1, 1) / 86400000;
  return { start, end: addMonths(start, 3) - 1 };
};

/**
 * History's "Bill period" holding `day`. Every day belongs to exactly one: a bill, the
 * projected quarter after the last bill, or, where no bill covers the day, a 91-day
 * window counted back from the next bill and cut short at the bill before. With no
 * bills, the calendar quarter. A period with no bill never starts before `firstDay`.
 */
const billPeriodAt = (day: Day, bills: Bill[], firstDay: Day): Period => {
  if (bills.some((bill) => day >= bill.start && day <= bill.end)) return billQuarterAt(day, bills)!;
  const fromFirstDay = ({ start, end }: Period): Period => ({ start: end >= firstDay ? Math.max(start, firstDay) : start, end });
  const projected = billQuarterAt(day, bills);
  if (projected) return fromFirstDay(projected);
  const later = bills.filter((bill) => bill.start > day);
  if (later.length === 0) return fromFirstDay(calendarQuarter(day));
  let end = Math.min(...later.map((bill) => bill.start)) - 1;
  while (end - QUARTER_DAYS >= day) end -= QUARTER_DAYS;
  const earlierEnds = bills.filter((bill) => bill.end < day).map((bill) => bill.end + 1);
  return fromFirstDay({ start: Math.max(end - QUARTER_DAYS + 1, ...earlierEnds), end });
};

export const presetPeriod = (preset: Preset, anchor: Day, bills: Bill[], firstDay: Day = -Infinity): Period => {
  switch (preset) {
    case "day":
      return { start: anchor, end: anchor };
    case "week": {
      const start = anchor - weekday(anchor);
      return { start, end: start + 6 };
    }
    case "month":
      return monthPeriod(anchor);
    case "quarter":
      return billPeriodAt(anchor, bills, firstDay);
    case "year": {
      const { year } = dayParts(anchor);
      return { start: Date.UTC(year, 0, 1) / 86400000, end: Date.UTC(year, 11, 31) / 86400000 };
    }
    case "custom":
      return { start: anchor, end: anchor };
  }
};

/** Moves one period back (-1) or forward (+1) at a time. */
export const stepPeriod = (
  preset: Preset,
  period: Period,
  direction: 1 | -1,
  bills: Bill[],
  firstDay: Day = -Infinity,
): Period => {
  switch (preset) {
    case "day":
    case "week":
    case "custom": {
      const length = periodDays(period);
      return { start: period.start + direction * length, end: period.end + direction * length };
    }
    case "month":
      return monthPeriod(direction === 1 ? period.end + 1 : period.start - 1);
    case "year":
      return presetPeriod("year", direction === 1 ? period.end + 1 : period.start - 1, bills);
    case "quarter":
      return billPeriodAt(direction === 1 ? period.end + 1 : period.start - 1, bills, firstDay);
  }
};
