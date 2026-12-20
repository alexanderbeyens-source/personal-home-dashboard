// Tab Fitness (docs/fitness.md). Pure logic: types, the local view of unsaved changes (the same
// rules as server/fitness.js), personal records, the prefill for a new set, the progress per
// exercise and the counters. Dates are "JJJJ-MM-DD" in Belgian time.

import { addDays, brusselsDate } from "../../shared/taken-herhaling.js";
import { LOCALE } from "../format";

export interface Exercise {
  id: string;
  naam: string;
  groep: string;
  verborgen: boolean;
  tijdstip: string | null;
}

export interface WorkoutSet {
  id: string;
  oefeningId: string;
  reps: number;
  kg: number;
  /** When the set was logged (device time). */
  tijd: string;
  tijdstip: string | null;
}

export interface Session {
  id: string;
  datum: string;
  start: string;
  einde: string | null;
  sets: WorkoutSet[];
}

export interface FitnessDoc {
  oefeningen: Exercise[];
  sessies: Session[];
  instellingen: { rustSeconden: number; tijdstip: string | null };
}

export interface FitnessData {
  fitness: FitnessDoc;
  today: string;
  stale: boolean;
  updatedAt: string;
}

export type FitnessOperation =
  | { type: "oefening-add"; oefening: { id: string; naam: string; groep: string }; tijdstip: string }
  | { type: "oefening-update"; id: string; naam?: string; groep?: string; verborgen?: boolean; tijdstip: string }
  | { type: "sessie-start"; sessie: { id: string; start: string } }
  | { type: "sessie-end"; id: string; einde: string }
  | { type: "sessie-reopen"; id: string }
  | { type: "sessie-delete"; id: string }
  | { type: "set-add"; sessieId: string; set: Omit<WorkoutSet, "tijdstip"> }
  | { type: "set-update"; sessieId: string; id: string; reps?: number; kg?: number; tijdstip: string }
  | { type: "set-delete"; sessieId: string; id: string }
  | { type: "instellingen"; rustSeconden: number; tijdstip: string };

export const FITNESS_URL = "/api/fitness";
export const FITNESS_CACHE_KEY = "northstar:fitness";
export const FITNESS_PENDING_KEY = "northstar:fitness-wachtend";
/** Everything Fitness keeps on the device; signing out removes it (src/offline.ts). */
export const FITNESS_DEVICE_KEYS = [FITNESS_CACHE_KEY, FITNESS_PENDING_KEY, "northstar:fitness-keuze", "northstar:fitness-rust", "northstar:fitness-grafiek"];

export const DEFAULT_REST_SECONDS = 90;
export const MIN_REST_SECONDS = 15;
export const MAX_REST_SECONDS = 600;
export const MAX_KG = 1000;
export const MAX_REPS = 1000;
export const KG_STEP = 2.5;
export const GROUPS = ["Borst", "Rug", "Benen", "Schouders", "Armen", "Core", "Cardio", "Andere"];

const byStart = (a: Session, b: Session) => a.start.localeCompare(b.start);

/** Shows unsaved operations the way the server applies them. */
export function applyFitnessLocally(list: FitnessDoc[], operations: FitnessOperation[]): FitnessDoc[] {
  const doc = list[0];
  if (!doc) return list;
  let { oefeningen, sessies, instellingen } = doc;
  const mapSession = (id: string, change: (session: Session) => Session) => {
    sessies = sessies.map((session) => (session.id === id ? change(session) : session));
  };
  for (const operation of operations) {
    switch (operation.type) {
      case "oefening-add":
        if (!oefeningen.some((exercise) => exercise.id === operation.oefening.id)) {
          oefeningen = [...oefeningen, { ...operation.oefening, naam: operation.oefening.naam.trim(), verborgen: false, tijdstip: operation.tijdstip }];
        }
        break;
      case "oefening-update": {
        const { type: _type, id, tijdstip, ...changes } = operation;
        oefeningen = oefeningen.map((exercise) => (exercise.id === id ? { ...exercise, ...changes, tijdstip } : exercise));
        break;
      }
      case "sessie-start":
        if (!sessies.some((session) => session.id === operation.sessie.id)) {
          sessies = [...sessies, { ...operation.sessie, datum: brusselsDate(operation.sessie.start), einde: null, sets: [] }].sort(byStart);
        }
        break;
      case "sessie-end":
        mapSession(operation.id, (session) => (session.einde ? session : { ...session, einde: operation.einde < session.start ? session.start : operation.einde }));
        break;
      case "sessie-reopen":
        mapSession(operation.id, (session) => ({ ...session, einde: null }));
        break;
      case "sessie-delete":
        sessies = sessies.filter((session) => session.id !== operation.id);
        break;
      case "set-add":
        mapSession(operation.sessieId, (session) => (session.sets.some((set) => set.id === operation.set.id)
          ? session
          : { ...session, sets: [...session.sets, { ...operation.set, tijdstip: null }].sort((a, b) => a.tijd.localeCompare(b.tijd)) }));
        break;
      case "set-update": {
        const { type: _type, sessieId, id, tijdstip, ...changes } = operation;
        mapSession(sessieId, (session) => ({ ...session, sets: session.sets.map((set) => (set.id === id ? { ...set, ...changes, tijdstip } : set)) }));
        break;
      }
      case "set-delete":
        mapSession(operation.sessieId, (session) => ({ ...session, sets: session.sets.filter((set) => set.id !== operation.id) }));
        break;
      case "instellingen":
        instellingen = { rustSeconden: operation.rustSeconden, tijdstip: operation.tijdstip };
        break;
    }
  }
  return [{ oefeningen, sessies, instellingen }];
}

/** The session that is still running (the newest one without an end). */
export function openSession(doc: FitnessDoc): Session | null {
  return [...doc.sessies].reverse().find((session) => !session.einde) ?? null;
}

/** Every set of every session in the order they were done, with the session they belong to. */
function allSets(doc: FitnessDoc) {
  return [...doc.sessies].sort(byStart).flatMap((session) => session.sets.map((set) => ({ set, session })));
}

export interface PersonalRecord {
  kg: number;
  reps: number;
  datum: string;
  setId: string;
}

/**
 * The record per exercise: the heaviest weight ever (with the most reps at that weight, and the
 * first time it was reached). Body-weight sets (0 kg) are no record.
 */
export function personalRecords(doc: FitnessDoc): Map<string, PersonalRecord> {
  const records = new Map<string, PersonalRecord>();
  for (const { set, session } of allSets(doc)) {
    if (set.kg <= 0) continue;
    const best = records.get(set.oefeningId);
    if (!best || set.kg > best.kg || (set.kg === best.kg && set.reps > best.reps)) {
      records.set(set.oefeningId, { kg: set.kg, reps: set.reps, datum: session.datum, setId: set.id });
    }
  }
  return records;
}

/**
 * The sets that were a new record when they were done: heavier than every earlier set of that
 * exercise. The very first time you do an exercise is no record yet (there is nothing to beat).
 */
export function recordSetIds(doc: FitnessDoc): Set<string> {
  const best = new Map<string, number>();
  const ids = new Set<string>();
  for (const { set } of allSets(doc)) {
    const previous = best.get(set.oefeningId);
    if (previous !== undefined && set.kg > previous && set.kg > 0) ids.add(set.id);
    if (previous === undefined || set.kg > previous) best.set(set.oefeningId, set.kg);
  }
  return ids;
}

/** Whether a new set would be a record right now (for the message right after saving). */
export function wouldBeRecord(doc: FitnessDoc, oefeningId: string, kg: number): boolean {
  let best: number | null = null;
  for (const { set } of allSets(doc)) if (set.oefeningId === oefeningId) best = best === null ? set.kg : Math.max(best, set.kg);
  return best !== null && kg > best && kg > 0;
}

/**
 * What to fill in for the next set: the last set of this exercise in this session, or else the
 * last set of the last session in which you did it. Null the very first time.
 */
export function prefill(doc: FitnessDoc, oefeningId: string, sessieId: string | null): { kg: number; reps: number } | null {
  const sets = allSets(doc).filter(({ set }) => set.oefeningId === oefeningId);
  const here = sessieId ? sets.filter(({ session }) => session.id === sessieId) : [];
  const last = (here.length ? here : sets).at(-1)?.set;
  return last ? { kg: last.kg, reps: last.reps } : null;
}

/** The sets of this exercise in the last earlier session where you did it ("Vorige keer"). */
export function previousTime(doc: FitnessDoc, oefeningId: string, sessieId: string | null): { datum: string; sets: WorkoutSet[] } | null {
  const sessions = [...doc.sessies].sort(byStart).reverse();
  for (const session of sessions) {
    if (session.id === sessieId) continue;
    const sets = session.sets.filter((set) => set.oefeningId === oefeningId);
    if (sets.length) return { datum: session.datum, sets };
  }
  return null;
}

/** Exercises in the order of the session: grouped by the first set of each. */
export function exercisesInSession(session: Session): { oefeningId: string; sets: WorkoutSet[] }[] {
  const groups: { oefeningId: string; sets: WorkoutSet[] }[] = [];
  for (const set of session.sets) {
    const group = groups.find((entry) => entry.oefeningId === set.oefeningId);
    if (group) group.sets.push(set);
    else groups.push({ oefeningId: set.oefeningId, sets: [set] });
  }
  return groups;
}

/** Visible exercises, most recently used first, then the others by group and name. */
export function exerciseChoices(doc: FitnessDoc): { recent: Exercise[]; byGroup: [string, Exercise[]][] } {
  const visible = doc.oefeningen.filter((exercise) => !exercise.verborgen);
  const lastUsed = new Map<string, string>();
  for (const { set } of allSets(doc)) lastUsed.set(set.oefeningId, set.tijd);
  const recent = visible
    .filter((exercise) => lastUsed.has(exercise.id))
    .sort((a, b) => lastUsed.get(b.id)!.localeCompare(lastUsed.get(a.id)!))
    .slice(0, 6);
  const groups = new Map<string, Exercise[]>();
  for (const exercise of visible) {
    const group = exercise.groep || "Andere";
    groups.set(group, [...(groups.get(group) ?? []), exercise]);
  }
  const order = (group: string) => (GROUPS.includes(group) ? GROUPS.indexOf(group) : GROUPS.length);
  const byGroup = [...groups.entries()]
    .sort(([a], [b]) => order(a) - order(b) || a.localeCompare(b, LOCALE))
    .map(([group, list]) => [group, [...list].sort((a, b) => a.naam.localeCompare(b.naam, LOCALE))] as [string, Exercise[]]);
  return { recent, byGroup };
}

export const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase(LOCALE) === b.trim().toLocaleLowerCase(LOCALE);

/** Progress of one exercise: the heaviest set per session, oldest first. */
export function progress(doc: FitnessDoc, oefeningId: string): { datum: string; sessieId: string; kg: number; reps: number; record: boolean }[] {
  const records = recordSetIds(doc);
  const points: { datum: string; sessieId: string; kg: number; reps: number; record: boolean }[] = [];
  for (const session of [...doc.sessies].sort(byStart)) {
    const sets = session.sets.filter((set) => set.oefeningId === oefeningId);
    if (!sets.length) continue;
    const top = sets.reduce((best, set) => (set.kg > best.kg || (set.kg === best.kg && set.reps > best.reps) ? set : best));
    points.push({ datum: session.datum, sessieId: session.id, kg: top.kg, reps: top.reps, record: sets.some((set) => records.has(set.id)) });
  }
  return points;
}

/** Monday of the week of a day (weeks start on Monday in Belgium). */
export function weekStart(day: string) {
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** Sessions this week (Monday to today) and this calendar month. */
export function counters(doc: FitnessDoc, today: string) {
  const monday = weekStart(today);
  const month = today.slice(0, 7);
  const withSets = doc.sessies.filter((session) => session.sets.length > 0 || !session.einde);
  return {
    week: withSets.filter((session) => session.datum >= monday && session.datum <= today).length,
    month: withSets.filter((session) => session.datum.startsWith(month) && session.datum <= today).length,
  };
}

// ---------- Formatting ----------

export const formatKg = (kg: number) => `${kg.toLocaleString(LOCALE, { maximumFractionDigits: 2 })} kg`;
export const formatSet = (set: Pick<WorkoutSet, "kg" | "reps">) => (set.kg > 0 ? `${formatKg(set.kg)} × ${set.reps}` : `${set.reps} reps`);

/** "Woensdag 16 december" (with the year when it is not this year). */
export function formatSessionDay(day: string, today: string) {
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  const text = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }), timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatClock(iso: string) {
  return new Intl.DateTimeFormat(LOCALE, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" }).format(new Date(iso));
}

/** "1 u 05 min" or "42 min". */
export function formatDuration(ms: number) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} u ${String(minutes % 60).padStart(2, "0")} min`;
}

/** "1:30" for a timer. */
export function formatSeconds(seconds: number) {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** A number typed on a phone: "52,5" and "52.5" both work. Null when it is not a number. */
export function parseNumber(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  return Number(clean);
}

/** Whether a weight is one the server accepts (0–1000, at most two decimals). */
export const validKg = (kg: number | null): kg is number => kg !== null && kg >= 0 && kg <= MAX_KG && Math.abs(Math.round(kg * 100) - kg * 100) < 1e-6;
export const validReps = (reps: number | null): reps is number => reps !== null && Number.isInteger(reps) && reps >= 1 && reps <= MAX_REPS;
