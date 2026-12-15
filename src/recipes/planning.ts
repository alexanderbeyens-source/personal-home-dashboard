// Week planning (v2, fase 1a; docs/recepten.md §14). Pure logic: weeks, local view of unsaved
// changes and the operations the server applies (server/planning.js). Dates are "JJJJ-MM-DD"
// in Belgian time; a week runs from Monday to Sunday.

export type Moment = "ontbijt" | "lunch" | "diner" | "snack";
export const MOMENTS: Moment[] = ["ontbijt", "lunch", "diner", "snack"];
export const MOMENT_LABELS: Record<Moment, string> = { ontbijt: "Ontbijt", lunch: "Lunch", diner: "Diner", snack: "Snack" };

export interface PlanItem {
  id: string;
  datum: string;
  moment: Moment;
  receptId: string;
  porties: number;
  versie: "origineel" | "gezonder";
  gewijzigd: string | null;
  /** Device time of the last change; the latest one wins (BR-REC-65). */
  tijdstip: string | null;
  door: string | null;
}

export interface PlanData {
  items: PlanItem[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

export type PlanOperation =
  | { type: "add"; item: PlanItem; overslaanAlsBestaat?: boolean }
  | { type: "update"; id: string; datum?: string; moment?: Moment; porties?: number; versie?: PlanItem["versie"]; tijdstip: string }
  | { type: "delete"; id: string };

export const PLAN_URL = "/api/recepten/week";

// ---------- Dates ----------

const DAY_MS = 86400000;
const toMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const fromMs = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (day: string, days: number) => fromMs(toMs(day) + days * DAY_MS);

/** The Monday of the week of a date. */
export function mondayOf(day: string) {
  const weekday = (new Date(toMs(day)).getUTCDay() + 6) % 7; // Monday 0 … Sunday 6
  return addDays(day, -weekday);
}

export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, index) => addDays(monday, index));

/** ISO week: { jaar, week } of the week that starts on this Monday (the Thursday decides the year). */
export function isoWeek(monday: string) {
  const thursday = addDays(monday, 3);
  const jaar = Number(thursday.slice(0, 4));
  const firstThursday = addDays(mondayOf(`${jaar}-01-04`), 3);
  return { jaar, week: Math.round((toMs(thursday) - toMs(firstThursday)) / (7 * DAY_MS)) + 1 };
}

/** "2026-W52" for the address bar. */
export function weekKey(monday: string) {
  const { jaar, week } = isoWeek(monday);
  return `${jaar}-W${String(week).padStart(2, "0")}`;
}

/** The Monday of "2026-W52", or null for something else. */
export function mondayOfWeekKey(key: string): string | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!match) return null;
  const week = Number(match[2]);
  if (week < 1 || week > 53) return null;
  const monday = addDays(mondayOf(`${match[1]}-01-04`), (week - 1) * 7);
  return weekKey(monday) === key ? monday : null;
}

const SHORT_MONTH = new Intl.DateTimeFormat("nl-BE", { day: "numeric", month: "short", timeZone: "UTC" });
const WEEKDAY = new Intl.DateTimeFormat("nl-BE", { weekday: "long", timeZone: "UTC" });
const SHORT_WEEKDAY = new Intl.DateTimeFormat("nl-BE", { weekday: "short", timeZone: "UTC" });

/** "maandag 21 dec." */
export const dayLabel = (day: string) => `${WEEKDAY.format(new Date(toMs(day)))} ${SHORT_MONTH.format(new Date(toMs(day)))}`;
/** "ma" */
/** "maandag 21 dec · diner", for the message after planning a dish. */
export const planLabel = (day: string, moment: Moment) => `${dayLabel(day)} · ${MOMENT_LABELS[moment].toLowerCase()}`;
export const shortDayLabel = (day: string) => SHORT_WEEKDAY.format(new Date(toMs(day))).replace(/\.$/, "");

/** "Week 52 · 21–27 dec." (or "28 dec.–3 jan." across months). */
export function weekLabel(monday: string, thisWeek?: string) {
  const sunday = addDays(monday, 6);
  const [first, last] = [SHORT_MONTH.format(new Date(toMs(monday))), SHORT_MONTH.format(new Date(toMs(sunday)))];
  const sameMonth = monday.slice(5, 7) === sunday.slice(5, 7);
  const range = sameMonth ? `${first.split(" ")[0]}–${last}` : `${first}–${last}`;
  // "Deze week" and "Volgende week" say more than a week number (UX report UC14).
  if (thisWeek === monday) return `Deze week · ${range}`;
  if (thisWeek && addDays(thisWeek, 7) === monday) return `Volgende week · ${range}`;
  if (thisWeek && addDays(thisWeek, -7) === monday) return `Vorige week · ${range}`;
  return `Week ${isoWeek(monday).week} · ${range}`;
}

// ---------- Operations ----------

/** Shows unsaved operations at once, the way the server applies them. */
export function applyPlanLocally(items: PlanItem[], operations: PlanOperation[]): PlanItem[] {
  let next = items;
  for (const operation of operations) {
    if (operation.type === "add") {
      if (next.some((item) => item.id === operation.item.id)) continue;
      const { item } = operation;
      if (operation.overslaanAlsBestaat && next.some((other) => other.receptId === item.receptId && other.datum === item.datum && other.moment === item.moment)) continue;
      next = [...next, item];
    } else if (operation.type === "update") {
      next = next.map((item) => (item.id === operation.id ? {
        ...item,
        ...(operation.datum !== undefined ? { datum: operation.datum } : {}),
        ...(operation.moment !== undefined ? { moment: operation.moment } : {}),
        ...(operation.porties !== undefined ? { porties: operation.porties } : {}),
        ...(operation.versie !== undefined ? { versie: operation.versie } : {}),
      } : item));
    } else {
      next = next.filter((item) => item.id !== operation.id);
    }
  }
  return next;
}

export function newPlanItem(id: string, datum: string, moment: Moment, receptId: string, porties: number, versie: PlanItem["versie"] = "origineel"): PlanItem {
  return { id, datum, moment, receptId, porties, versie, gewijzigd: null, tijdstip: null, door: null };
}

/** "Kopieer naar volgende week": every dish 7 days later, skipping what is planned there already. */
export function copyWeekOperations(items: PlanItem[], monday: string, newId: () => string): PlanOperation[] {
  const days = new Set(weekDays(monday));
  return items
    .filter((item) => days.has(item.datum))
    .map((item) => ({ type: "add", item: { ...newPlanItem(newId(), addDays(item.datum, 7), item.moment, item.receptId, item.porties), versie: item.versie }, overslaanAlsBestaat: true }));
}

/** The items of one day, ordered by moment. */
export function itemsOfDay(items: PlanItem[], day: string) {
  return items.filter((item) => item.datum === day).sort((a, b) => MOMENTS.indexOf(a.moment) - MOMENTS.indexOf(b.moment));
}

/** Portions: 0,5 to 20 in steps of 0,5 (the same rule as the server). */
export function nextPlanPortions(current: number, direction: 1 | -1) {
  const step = current < 1 || (current === 1 && direction === -1) ? 0.5 : 1;
  const next = Math.round((current + direction * step) * 2) / 2;
  return Math.min(20, Math.max(0.5, next));
}

export const PLAN_CACHE_KEY = "northstar.planning";
export const PLAN_PENDING_KEY = "northstar.planning-pending";
