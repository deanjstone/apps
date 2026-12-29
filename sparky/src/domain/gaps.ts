import type { ChannelId, Readings } from "./types.ts";
import { CHANNELS } from "./types.ts";

/** A monitor gap, as a half-open stretch of epoch seconds. */
export interface Gap {
  start: number;
  end: number;
}

/** A run of this many consecutive identical intervals is a monitor gap. */
export const MIN_FLAT_RUN = 4;

const rowKey = (readings: Readings, index: number): string =>
  CHANNELS.map((channel: ChannelId) => readings.kwh[channel][index]!.toFixed(4)).join("|");

/**
 * Finds monitor gaps by flat runs: four or more consecutive intervals whose mains and
 * circuit values are identical to 4 decimal places (which covers exactly 0 too). The
 * Emporia exports repeat the last value rather than leaving a hole, so a plain zero
 * check would miss the Feb–Apr 2026 outage. `missing[i]` is true for rows inside a gap;
 * those readings must be treated as missing, never as usage.
 */
export const detectGaps = (
  readings: Readings,
  minRun: number = MIN_FLAT_RUN,
): { gaps: Gap[]; missing: boolean[] } => {
  const count = readings.t.length;
  const missing = new Array<boolean>(count).fill(false);
  const gaps: Gap[] = [];

  let runStart = 0;
  while (runStart < count) {
    const key = rowKey(readings, runStart);
    let runEnd = runStart;
    while (
      runEnd + 1 < count &&
      readings.t[runEnd]! + readings.dur[runEnd]! === readings.t[runEnd + 1]! &&
      rowKey(readings, runEnd + 1) === key
    ) {
      runEnd += 1;
    }
    if (runEnd - runStart + 1 >= minRun) {
      for (let index = runStart; index <= runEnd; index += 1) missing[index] = true;
      const start = readings.t[runStart]!;
      const end = readings.t[runEnd]! + readings.dur[runEnd]!;
      const previous = gaps[gaps.length - 1];
      if (previous && previous.end === start) previous.end = end;
      else gaps.push({ start, end });
    }
    runStart = runEnd + 1;
  }

  return { gaps, missing };
};
