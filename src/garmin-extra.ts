// The rationed Garmin values (HRV, VO2max, fitness age, weight) as last received on this device.
// Only in this browser, and removed when signing out (DEVICE_KEYS in offline.ts).
import type { GarminExtraResults } from "./types";

export const GARMIN_EXTRA_KEY = "northstar.garmin-extra";
const IDS = ["hrv", "vo2Max", "fitnessAge", "weight"] as const;
const EMPTY: GarminExtraResults = { hrv: null, vo2Max: null, fitnessAge: null, weight: null };

/** The most recently fetched version of each item. */
export function mergeGarminExtra(first: GarminExtraResults, second: GarminExtraResults): GarminExtraResults {
  const merged: Record<string, unknown> = {};
  for (const id of IDS) {
    const [a, b] = [first[id], second[id]];
    merged[id] = a && b ? (a.fetchedAt > b.fetchedAt ? a : b) : a ?? b ?? null;
  }
  return merged as unknown as GarminExtraResults;
}

export function readGarminExtra(): GarminExtraResults {
  try {
    const stored = JSON.parse(window.localStorage.getItem(GARMIN_EXTRA_KEY) ?? "null");
    if (!stored || typeof stored !== "object") return EMPTY;
    const valid = IDS.map((id) => [id, typeof stored[id]?.fetchedAt === "string" && typeof stored[id].value === "object" ? stored[id] : null]);
    return Object.fromEntries(valid) as GarminExtraResults;
  } catch {
    return EMPTY;
  }
}

export function storeGarminExtra(items: GarminExtraResults) {
  try {
    window.localStorage.setItem(GARMIN_EXTRA_KEY, JSON.stringify(items));
  } catch {
    // Storage blocked or full: the values then only show while the server still has them.
  }
}
