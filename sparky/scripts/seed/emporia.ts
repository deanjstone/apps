/**
 * Reads Emporia Vue exports into readings rows.
 * Timestamps are Etc/GMT-10, a fixed UTC+10, so the conversion to a UTC
 * instant has no ambiguity. The header names the unit (kW or kWh), the times give the
 * interval, and kW is turned into kWh over that interval.
 */

export type RowKwh = [rest: number, c1: number, c2: number, c3: number];

export type Resolution = "15MIN" | "1H";

/** The export is readable but its interval is not the one picked: the other pick may be the right file. */
export class ResolutionMismatch extends Error {
  override name = "ResolutionMismatch";
}

export interface Row {
  /** Interval start, epoch seconds (UTC). */
  t: number;
  dur: number;
  kwh: RowKwh;
}

/** The only channels with clamps: Mains_A is rest of house, then Circuit_1 to Circuit_3. */
const COLUMNS = ["Mains_A", "Circuit_1", "Circuit_2", "Circuit_3"] as const;

const EXPORT_OFFSET_SECONDS = 10 * 3600;
const INTERVAL_SECONDS: Record<Resolution, number> = { "15MIN": 900, "1H": 3600 };
const isFixedUtcPlus10 = (zone: string): boolean => {
  try {
    return [0, 6].every((month) =>
      new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
        .formatToParts(new Date(Date.UTC(2026, month, 1)))
        .some((part) => part.type === "timeZoneName" && part.value === "GMT+10:00"),
    );
  } catch {
    return false;
  }
};

const intervalWords = (resolution: Resolution): string => (resolution === "15MIN" ? "15-minute" : "hourly");

const resolutionName = (resolution: Resolution): string => (resolution === "15MIN" ? "15MIN" : "1H");

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

const parseTime = (value: string): number => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Unreadable Emporia time: ${value}`);
  const month = Number(match[1]);
  const day = Number(match[2]);
  const year = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  const utc = Date.UTC(year, month - 1, day, hour, minute, second);
  const parsed = new Date(utc);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day ||
    parsed.getUTCHours() !== hour ||
    parsed.getUTCMinutes() !== minute ||
    parsed.getUTCSeconds() !== second
  ) {
    throw new Error(`Unreadable Emporia time: ${value}`);
  }
  return utc / 1000 - EXPORT_OFFSET_SECONDS;
};

const parseUnit = (header: string[], indexes: number[]): "kW" | "kWh" => {
  const units = indexes.map((index) => {
    const cell = header[index] ?? "";
    const match = /\(([^)]+)\)\s*$/.exec(cell);
    const raw = match?.[1]?.trim().toLowerCase() ?? "";
    if (raw === "kw" || raw === "kwatts" || raw === "kilowatts") return "kW" as const;
    if (raw === "kwh" || raw === "kwhs" || raw === "kilowatt-hours" || raw === "kilowatt hours") return "kWh" as const;
    throw new Error(`Emporia export names an unknown unit "${match?.[1] ?? "none"}"; read a kW or kWh export.`);
  });
  const first = units[0]!;
  if (units.some((unit) => unit !== first)) {
    throw new Error("Emporia export mixes kW and kWh columns; sparky needs one unit for every channel.");
  }
  return first;
};

const checkTimezone = (header: string[]): void => {
  const match = /\(([^)]+)\)/.exec(header[0] ?? "");
  const zone = match?.[1]?.trim();
  if (zone === undefined) {
    throw new Error("Emporia export does not name its time zone; sparky reads Etc/GMT-10 exports.");
  }
  if (!isFixedUtcPlus10(zone)) {
    throw new Error(`Emporia export is in ${zone}; sparky reads Etc/GMT-10 exports. Export it in UTC+10 time and try again.`);
  }
};

export const parseExport = (csv: string, expectedResolution?: Resolution): Row[] => {
  const lines = csv.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const header = (lines[0] ?? "").split(",").map((cell) => cell.trim());
  checkTimezone(header);
  const indexes = COLUMNS.map((column) => {
    const index = header.findIndex((name) => new RegExp(`-${column}\\s*\\(`, "i").test(name));
    if (index < 0) throw new Error(`Emporia export has no ${column} column`);
    return index;
  });
  const unit = parseUnit(header, indexes);

  const readings: Array<{ t: number; values: number[] }> = [];
  const allTimes: number[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(",").map((cell) => cell.trim());
    const t = parseTime(cells[0] ?? "");
    allTimes.push(t);
    const values = indexes.map((index) => {
      const raw = cells[index] ?? "";
      if (raw === "" || /^no ct$/i.test(raw)) return null;
      const value = Number(raw);
      if (!Number.isFinite(value)) throw new Error(`Emporia export has a value that is not a number at ${cells[0]}: "${raw}".`);
      if (value < 0) throw new Error(`Emporia export has a negative value at ${cells[0]}.`);
      return value;
    });
    if (values.some((value) => value === null)) continue;
    readings.push({ t, values: values as number[] });
  }

  if (allTimes.length === 0) return [];
  const times = [...new Set(allTimes)].sort((a, b) => a - b);
  let inferred: Resolution | null = null;
  if (times.length > 1) {
    let spacing = 0;
    for (let index = 1; index < times.length; index += 1) {
      spacing = gcd(spacing, times[index]! - times[index - 1]!);
    }
    if (spacing === INTERVAL_SECONDS["15MIN"]) inferred = "15MIN";
    else if (spacing === INTERVAL_SECONDS["1H"]) inferred = "1H";
    else {
      const seconds = spacing > 0 ? spacing : 0;
      throw new Error(`Emporia export puts its readings ${seconds} seconds apart; sparky reads 15-minute or hourly exports.`);
    }
  } else {
    throw new Error("Emporia export has too few readings to tell its interval; upload a longer export.");
  }

  if (expectedResolution !== undefined && inferred !== expectedResolution) {
    throw new ResolutionMismatch(
      `This is a ${intervalWords(inferred)} export, but ${intervalWords(expectedResolution)} was chosen. Choose ${resolutionName(inferred)} and upload it again.`,
    );
  }

  const dur = INTERVAL_SECONDS[inferred];
  const scale = unit === "kW" ? dur / 3600 : 1;
  return readings.map(({ t, values }) => ({
    t,
    dur,
    kwh: values.map((value) => Math.round(value * scale * 1e5) / 1e5) as RowKwh,
  }));
};

/**
 * 15MIN rows are the canonical readings; 1H rows fill the hours no 15MIN row covers
 * (year one). Re-imports upsert by instant, the later row winning, and the result is
 * sorted by time.
 */
export const mergeRows = (fifteen: Row[], hourly: Row[]): Row[] => {
  const byInstant = new Map<number, Row>();
  for (const row of fifteen) byInstant.set(row.t, row);
  const coveredHours = new Set<number>();
  for (const row of byInstant.values()) coveredHours.add(Math.floor(row.t / 3600));
  const hourlyByInstant = new Map<number, Row>();
  for (const row of hourly) if (!coveredHours.has(Math.floor(row.t / 3600))) hourlyByInstant.set(row.t, row);
  return [...byInstant.values(), ...hourlyByInstant.values()].sort((a, b) => a.t - b.t);
};
