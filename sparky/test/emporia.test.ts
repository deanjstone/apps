import { describe, expect, it } from "vitest";
import { mergeRows, parseExport } from "../scripts/seed/emporia.ts";

const header = (unit: string) =>
  `Time Bucket (Etc/GMT-10),main-Mains_A (${unit}),main-Mains_B (${unit}),main-Mains_C (${unit}),main-Circuit_1 (${unit}),main-Circuit_2 (${unit}),main-Circuit_3 (${unit}),main-Circuit_4 (${unit})`;

describe("parseExport", () => {
  it("reads UTC+10 time as a fixed UTC+10 instant", () => {
    const csv = [header("kWatts"), "11/06/2026 08:45:00,0.4,No CT,No CT,0.1,0.2,0.3,No CT", "11/06/2026 09:00:00,0.4,No CT,No CT,0.1,0.2,0.3,No CT"].join("\n");
    const [row] = parseExport(csv, "15MIN");
    // 08:45 at UTC+10 is 22:45 UTC the day before
    expect(row!.t).toBe(Date.UTC(2026, 10, 5, 22, 45) / 1000);
  });

  it("turns 15 minute kW into kWh and keeps 1 hour kWh as it is", () => {
    const power = parseExport([header("kWatts"), "11/06/2026 08:45:00,4,No CT,No CT,1,2,0.4,No CT", "11/06/2026 09:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "15MIN");
    expect(power[0]).toMatchObject({ dur: 900, kwh: [1, 0.25, 0.5, 0.1] });
    const energy = parseExport([header("kWhs"), "11/06/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT", "11/06/2026 09:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "1H");
    expect(energy[0]).toMatchObject({ dur: 3600, kwh: [4, 1, 2, 0.4] });
  });

  it("only reads Mains_A and Circuits 1 to 3", () => {
    const [row] = parseExport([header("kWhs"), "11/06/2026 08:00:00,1,9,9,2,3,4,9", "11/06/2026 09:00:00,1,9,9,2,3,4,9"].join("\n"), "1H");
    expect(row!.kwh).toEqual([1, 2, 3, 4]);
  });

  it("skips rows where a clamp reads no value", () => {
    const csv = [header("kWhs"), "11/06/2026 08:00:00,No CT,No CT,No CT,2,3,4,No CT", "11/06/2026 09:00:00,No CT,No CT,No CT,2,3,4,No CT"].join("\n");
    expect(parseExport(csv, "1H")).toEqual([]);
  });

  it("refuses a one-row export, because its interval cannot be checked, even when the pick matches", () => {
    const csv = [header("kWhs"), "11/06/2026 08:00:00,4,No CT,No CT,2,3,4,No CT"].join("\n");
    expect(() => parseExport(csv, "1H")).toThrow(/too few readings/);
    expect(() => parseExport(csv)).toThrow(/too few readings/);
  });

  it("refuses a text cell in a reading column instead of skipping the row", () => {
    const csv = [header("kWhs"), "11/06/2026 08:00:00,1,No CT,No CT,2,3,4,No CT", "11/06/2026 09:00:00,n/a,No CT,No CT,2,3,4,No CT"].join("\n");
    expect(() => parseExport(csv, "1H")).toThrow(/not a number.*11\/06\/2026 09:00:00/);
  });

  it("skips empty cells instead of storing zero", () => {
    const csv = [
      header("kWhs"),
      "11/06/2026 08:00:00,1,No CT,No CT,2,3,4,No CT",
      "11/06/2026 09:00:00,,No CT,No CT,2,3,4,No CT",
      "11/06/2026 10:00:00,5,No CT,No CT,2,3,4,No CT",
    ].join("\n");
    expect(parseExport(csv, "1H").map((row) => row.kwh[0])).toEqual([1, 5]);
  });

  it("reads the interval from the times and refuses a mismatched pick", () => {
    const hourly = [
      header("kWhs"),
      "11/06/2026 08:00:00,4,No CT,No CT,2,3,4,No CT",
      "11/06/2026 09:00:00,5,No CT,No CT,2,3,4,No CT",
    ].join("\n");
    expect(() => parseExport(hourly, "15MIN")).toThrow(/hourly.*15-minute/);
    expect(parseExport(hourly, "1H").map((row) => row.dur)).toEqual([3600, 3600]);
  });

  it("uses the header unit: kWh is already energy and kW scales by the interval", () => {
    const energy = parseExport([header("kWhs"), "11/06/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT", "11/06/2026 08:15:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "15MIN");
    expect(energy[0]).toMatchObject({ dur: 900, kwh: [4, 1, 2, 0.4] });
    const power = parseExport([header("kWatts"), "11/06/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT", "11/06/2026 09:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "1H");
    expect(power[0]).toMatchObject({ dur: 3600, kwh: [4, 1, 2, 0.4] });
  });

  it("checks the header time zone", () => {
    const otherZone = header("kWhs").replace("Etc/GMT-10", "Europe/London");
    expect(() => parseExport([otherZone, "11/06/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "1H")).toThrow(/time zone|Etc\/GMT-10/);
    const missing = header("kWhs").replace("Time Bucket (Etc/GMT-10)", "Time Bucket");
    expect(() => parseExport([missing, "11/06/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "1H")).toThrow(/time zone/);
  });

  it("refuses a negative value and an impossible date", () => {
    expect(() => parseExport([header("kWhs"), "11/06/2026 08:00:00,4,No CT,No CT,-1,2,0.4,No CT"].join("\n"), "1H")).toThrow(/negative/);
    expect(() => parseExport([header("kWhs"), "31/02/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "1H")).toThrow(/Unreadable Emporia time/);
    expect(() => parseExport([header("kWhs"), "13/13/2026 08:00:00,4,No CT,No CT,1,2,0.4,No CT"].join("\n"), "1H")).toThrow(/Unreadable Emporia time/);
  });
});

describe("mergeRows", () => {
  const quarterHours = (start: number, kwh: number) =>
    [0, 1, 2, 3].map((index) => ({ t: start + index * 900, dur: 900, kwh: [kwh, 0, 0, 0] as [number, number, number, number] }));

  it("uses 15 minute rows and fills the other hours from 1 hour rows", () => {
    const base = Date.UTC(2026, 0, 1) / 1000;
    const fifteen = quarterHours(base, 0.1);
    const hourly = [
      { t: base, dur: 3600, kwh: [9, 0, 0, 0] as [number, number, number, number] },
      { t: base + 3600, dur: 3600, kwh: [0.5, 0, 0, 0] as [number, number, number, number] },
    ];
    const merged = mergeRows(fifteen, hourly);
    expect(merged).toHaveLength(5);
    expect(merged.slice(0, 4).every((row) => row.dur === 900)).toBe(true);
    expect(merged[4]).toMatchObject({ t: base + 3600, dur: 3600 });
  });

  it("lets a later row win for the same instant and sorts by time", () => {
    const base = Date.UTC(2026, 0, 1) / 1000;
    const first = [{ t: base, dur: 900, kwh: [1, 0, 0, 0] as [number, number, number, number] }];
    const second = [
      { t: base + 900, dur: 900, kwh: [2, 0, 0, 0] as [number, number, number, number] },
      { t: base, dur: 900, kwh: [3, 0, 0, 0] as [number, number, number, number] },
    ];
    const merged = mergeRows([...first, ...second], []);
    expect(merged.map((row) => row.kwh[0])).toEqual([3, 2]);
  });
});
