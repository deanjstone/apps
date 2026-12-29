/**
 * Time in sparky. Readings are UTC instants (epoch seconds); days, weeks and bill
 * quarters are Australia/Sydney local dates. A `Day` is the
 * number of days since 1970-01-01 of a Sydney local date, so day arithmetic is plain
 * integer arithmetic and a DST day simply has 23 or 25 hours.
 */

export type Day = number;

const SECONDS_PER_DAY = 86400;

/**
 * Sydney daylight time: from the first Sunday in October (02:00 standard time) to the
 * first Sunday in April (03:00 daylight time). Both changes fall at 16:00 UTC on the
 * Saturday before. Written as rules so that bucketing 43,000 readings needs no Intl call.
 */
const firstSundayChange = (year: number, monthIndex: number): number => {
  const dayOfWeek = new Date(Date.UTC(year, monthIndex, 1)).getUTCDay();
  const firstSunday = 1 + ((7 - dayOfWeek) % 7);
  return Date.UTC(year, monthIndex, firstSunday - 1, 16) / 1000;
};

export const sydneyOffsetMinutes = (epochSec: number): number => {
  const year = new Date(epochSec * 1000).getUTCFullYear();
  const daylight =
    epochSec < firstSundayChange(year, 3) || epochSec >= firstSundayChange(year, 9);
  return daylight ? 660 : 600;
};

export const tzLabel = (epochSec: number): "AEDT" | "AEST" =>
  sydneyOffsetMinutes(epochSec) === 660 ? "AEDT" : "AEST";

export const dayOf = (epochSec: number): Day =>
  Math.floor((epochSec + sydneyOffsetMinutes(epochSec) * 60) / SECONDS_PER_DAY);

export const isoToDay = (iso: string): Day => {
  const [year, month, date] = iso.split("-").map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, date) / 86400000;
};

export const dayToIso = (day: Day): string => new Date(day * 86400000).toISOString().slice(0, 10);

/** Epoch seconds of local midnight at the start of `day`. */
export const dayStart = (day: Day): number => {
  const naive = day * SECONDS_PER_DAY;
  const guess = naive - sydneyOffsetMinutes(naive - 10 * 3600) * 60;
  return naive - sydneyOffsetMinutes(guess) * 60;
};

export const dayLengthSec = (day: Day): number => dayStart(day + 1) - dayStart(day);

export interface DayParts {
  year: number;
  month: number;
  date: number;
}

export const dayParts = (day: Day): DayParts => {
  const value = new Date(day * 86400000);
  return { year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, date: value.getUTCDate() };
};

const daysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

const fromParts = (year: number, month: number, date: number): Day =>
  Date.UTC(year, month - 1, Math.min(date, daysInMonth(year, month))) / 86400000;

export const addMonths = (day: Day, months: number): Day => {
  const { year, month, date } = dayParts(day);
  const index = year * 12 + (month - 1) + months;
  return fromParts(Math.floor(index / 12), (index % 12 + 12) % 12 + 1, date);
};

export const addYears = (day: Day, years: number): Day => addMonths(day, years * 12);

/** 0 = Monday … 6 = Sunday. */
export const weekday = (day: Day): number => (day + 3) % 7;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** 9am to 5pm, Monday to Friday, Sydney time. Public holidays are not excluded. */
export const isOffPeak = (epochSec: number): boolean => {
  const local = epochSec + sydneyOffsetMinutes(epochSec) * 60;
  const day = Math.floor(local / SECONDS_PER_DAY);
  const hour = Math.floor((local - day * SECONDS_PER_DAY) / 3600);
  return weekday(day) < 5 && hour >= 9 && hour < 17;
};

export const formatDay = (day: Day, withYear = true): string => {
  const { year, month, date } = dayParts(day);
  return `${date} ${MONTHS[month - 1]}${withYear ? ` ${year}` : ""}`;
};

export const formatWeekday = (day: Day): string => WEEKDAYS[weekday(day)] ?? "";

/** "6 Nov 2026 9:45 local time", the form used for "Monitor data to …". */
export const formatInstant = (epochSec: number): string => {
  const offset = sydneyOffsetMinutes(epochSec);
  const local = epochSec + offset * 60;
  const day = Math.floor(local / SECONDS_PER_DAY);
  const minutes = Math.floor((local - day * SECONDS_PER_DAY) / 60);
  const hh = Math.floor(minutes / 60);
  const mm = String(minutes % 60).padStart(2, "0");
  return `${formatDay(day)} ${hh}:${mm} ${tzLabel(epochSec)}`;
};
