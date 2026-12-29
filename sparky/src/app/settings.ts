import type { CircuitId } from "../domain/types.ts";

export interface Settings {
  /** Display labels for the clamps. The household sets them; they default to "Circuit 1/2/3". */
  labels: Record<"c1" | "c2" | "c3", string>;
  /** "Monitor data to" turns amber once the newest reading is older than this many hours. */
  staleHours: number;
}

export const DEFAULT_SETTINGS: Settings = {
  labels: { c1: "Circuit 1", c2: "Circuit 2", c3: "Circuit 3" },
  staleHours: 24,
};


export const STALE_CHOICES = [6, 12, 24, 48, 72, 168];

const KEY = "sparky.settings.v1";

export const loadSettings = (): Settings => {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Settings> | null;
    return {
      labels: { ...DEFAULT_SETTINGS.labels, ...(stored?.labels ?? {}) },
      staleHours: Number.isFinite(stored?.staleHours) ? (stored!.staleHours as number) : DEFAULT_SETTINGS.staleHours,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
};

export const saveSettings = (settings: Settings): void => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch (error) {
    console.warn("Settings could not be saved on this device", error);
  }
};

export const channelLabel = (settings: Settings, id: CircuitId): string =>
  settings.labels[id] || DEFAULT_SETTINGS.labels[id];

/** Each circuit's name as shown on screen, for sorting. */
export const labelsFor = (settings: Settings): Record<CircuitId, string> => ({
  c1: channelLabel(settings, "c1"),
  c2: channelLabel(settings, "c2"),
  c3: channelLabel(settings, "c3"),
});

/** One chart colour per channel, from the frontend chart tokens. */
export const channelColor = (id: CircuitId | "all"): string =>
  ({ all: "var(--chart-1)", c1: "var(--chart-2)", c2: "var(--chart-3)", c3: "var(--chart-4)" })[id];
