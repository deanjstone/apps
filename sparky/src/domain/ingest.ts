import type { ChannelId, Readings } from "./types.ts";
import { CHANNELS } from "./types.ts";

/**
 * The API's column shape: channels with no stored row at an instant are null. `end` (epoch seconds, where
 * the writing export's last interval stops) and `partial` (the row is that last interval) say how far each
 * figure can be trusted; without them a row counts as complete and newer than the seed.
 */
export interface IngestedReadings {
  t: number[];
  dur: number[];
  kwh: Record<ChannelId, (number | null)[]>;
  end?: Record<ChannelId, (number | null)[]>;
  partial?: Record<ChannelId, (boolean | null)[]>;
}

/** One figure for one channel and interval. */
interface Figure {
  kwh: number;
  end: number;
  partial: boolean;
  /** The house total of the export at this instant: it settles two part-finished figures. */
  total: number;
}

type Figures = Partial<Record<ChannelId, Figure>>;

interface RowState {
  t: number;
  dur: number;
  figures: Figures;
}

const QUARTER_SECONDS = 900;
const HOUR_SECONDS = 3600;

/** The seed counts as an export that ends at its last reading, so only that reading is part-finished. */
const seedRowsOf = (seed: Readings): RowState[] => {
  const last = seed.t.reduce((latest, t, index) => Math.max(latest, t + (seed.dur[index] ?? QUARTER_SECONDS)), 0);
  return seed.t.map((t, index) => {
    const dur = seed.dur[index] ?? QUARTER_SECONDS;
    const total = CHANNELS.reduce((sum, channel) => sum + (seed.kwh[channel][index] ?? 0), 0);
    const figures: Figures = {};
    for (const channel of CHANNELS) {
      figures[channel] = { kwh: seed.kwh[channel][index] ?? 0, end: last, partial: t + dur === last, total };
    }
    return { t, dur, figures };
  });
};

const ingestedRowsOf = (ingested: IngestedReadings): RowState[] => {
  const rows: RowState[] = [];
  ingested.t.forEach((t, index) => {
    const figures: Figures = {};
    const total = CHANNELS.reduce((sum, channel) => sum + (ingested.kwh[channel]?.[index] ?? 0), 0);
    for (const channel of CHANNELS) {
      const value = ingested.kwh[channel]?.[index];
      if (typeof value !== "number" || !Number.isFinite(value)) continue;
      figures[channel] = {
        kwh: value,
        end: ingested.end?.[channel][index] ?? Number.POSITIVE_INFINITY,
        partial: ingested.partial?.[channel][index] ?? false,
        total,
      };
    }
    if (Object.keys(figures).length > 0) rows.push({ t, dur: ingested.dur[index] ?? QUARTER_SECONDS, figures });
  });
  return rows;
};

/**
 * Which of two figures for the same channel and instant to show; `later` is the later upload. A complete
 * one beats a part-finished one. Two complete ones go to the later export end, two part-finished ones to
 * the higher house total (usage only adds up), and a tie to the later upload.
 */
const winner = (earlier: Figure, later: Figure): Figure => {
  if (earlier.partial !== later.partial) return earlier.partial ? later : earlier;
  if (later.partial) return later.total >= earlier.total ? later : earlier;
  return later.end >= earlier.end ? later : earlier;
};

const hourOf = (t: number): number => Math.floor(t / HOUR_SECONDS) * HOUR_SECONDS;

const quartersOf = (hour: number): number[] => [0, 1, 2, 3].map((index) => hour + index * QUARTER_SECONDS);

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * One channel of an hour that has both an hourly total and finer rows. A complete total holds against
 * part-finished quarters and against quarters from an export that ended earlier: the quarters an export at
 * least as late completed keep their values, and the rest share what the total leaves over, keeping the
 * shape of older complete quarters where they cover it. A part-finished total is only a lower bound, so
 * complete quarters keep their values and the others share what is left of it.
 */
const fitHour = (fine: Map<number, RowState>, inHour: RowState[], hourly: Figure, hour: number, channel: ChannelId): void => {
  const held = (figure: Figure) => !figure.partial && (hourly.partial || figure.end >= hourly.end);
  const heldSum = sum(inHour.map((row) => row.figures[channel]).map((figure) => (figure && held(figure) ? figure.kwh : 0)));
  const rest = Math.max(0, hourly.kwh - heldSum);
  const open = quartersOf(hour).filter((quarter) => {
    const figure = fine.get(quarter)?.figures[channel];
    return figure === undefined || !held(figure);
  });
  // Off-grid rows (a post at seven minutes past) that are not held give way to a complete hourly total.
  if (!hourly.partial) {
    for (const row of inHour) {
      const figure = row.figures[channel];
      if (figure && !held(figure) && !quartersOf(hour).includes(row.t)) row.figures[channel] = { ...figure, kwh: 0 };
    }
  }
  if (open.length === 0) return;

  const current = open.map((quarter) => fine.get(quarter)?.figures[channel]);
  const older = current.map((figure) => (figure && !figure.partial ? figure.kwh : null));
  let shares: number[];
  if (hourly.partial) {
    const started = current.map((figure) => figure?.kwh ?? 0);
    const short = Math.max(0, rest - sum(started));
    const absent = current.filter((figure) => figure === undefined).length;
    shares = started.map((value, index) => {
      if (absent === 0) return value + short / open.length;
      return current[index] === undefined ? short / absent : value;
    });
  } else {
    const olderSum = sum(older.map((value) => value ?? 0));
    const unknown = older.filter((value) => value === null).length;
    shares = older.map((value) => {
      if (unknown > 0 && olderSum <= rest) return value ?? (rest - olderSum) / unknown;
      if (olderSum > 0) return ((value ?? 0) * rest) / olderSum;
      return rest / open.length;
    });
  }
  open.forEach((quarter, index) => {
    const row = fine.get(quarter) ?? { t: quarter, dur: QUARTER_SECONDS, figures: {} };
    row.figures[channel] = { ...hourly, kwh: shares[index]! };
    fine.set(quarter, row);
  });
};

/**
 * Lays the ingested readings over the committed seed, one channel at a time (see `winner`). An hour with
 * finer rows shows them, fitted to any hourly total for the hour (see `fitHour`); an hour with none keeps
 * its hourly row. The result is sorted by time, as the model expects.
 */
export const mergeReadings = (seed: Readings, ingested: IngestedReadings): Readings => {
  const fine = new Map<number, RowState>();
  const hourly = new Map<number, RowState>();
  for (const row of [...seedRowsOf(seed), ...ingestedRowsOf(ingested)]) {
    const target = row.dur < HOUR_SECONDS ? fine : hourly;
    const key = row.dur < HOUR_SECONDS ? row.t : hourOf(row.t);
    const existing = target.get(key);
    if (existing === undefined) {
      target.set(key, { t: row.t, dur: row.dur, figures: { ...row.figures } });
      continue;
    }
    for (const channel of CHANNELS) {
      const next = row.figures[channel];
      const held = existing.figures[channel];
      if (next) existing.figures[channel] = held ? winner(held, next) : next;
    }
    existing.dur = row.dur;
  }

  // Index the fine rows by hour once: scanning every row for each hour and channel made long merges quadratic.
  const fineByHour = new Map<number, RowState[]>();
  for (const row of fine.values()) {
    const hour = hourOf(row.t);
    const rows = fineByHour.get(hour);
    if (rows === undefined) fineByHour.set(hour, [row]);
    else rows.push(row);
  }
  for (const [hour, row] of hourly) {
    const inHour = fineByHour.get(hour);
    if (inHour === undefined) continue;
    for (const channel of CHANNELS) {
      const total = row.figures[channel];
      if (total) fitHour(fine, inHour, total, hour, channel);
    }
  }

  const kept = [...fine.values()];
  for (const [hour, row] of hourly) {
    if (!fineByHour.has(hour)) kept.push({ ...row, t: hour });
  }
  kept.sort((a, b) => a.t - b.t);
  const pick = (channel: ChannelId) => kept.map((row) => row.figures[channel]?.kwh ?? 0);
  return {
    t: kept.map((row) => row.t),
    dur: kept.map((row) => row.dur),
    kwh: { rest: pick("rest"), c1: pick("c1"), c2: pick("c2"), c3: pick("c3") },
  };
};
