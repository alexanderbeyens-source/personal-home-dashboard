// Tab Taken (docs/taken.md). Pure logic: types, the local view of unsaved changes (the same rules
// as server/taken.js) and the lists the views show. Dates are "JJJJ-MM-DD" in Belgian time.

import { addDays, type RepeatRule } from "../../shared/taken-herhaling.js";
import { LOCALE } from "../format";

export type Status = "te-doen" | "bezig" | "klaar";
export const STATUS_LABELS: Record<Status, string> = { "te-doen": "Te doen", bezig: "Bezig", klaar: "Klaar" };

export interface Repeat {
  tekst: string;
  regel: RepeatRule;
}

export interface Task {
  id: string;
  ouderId: string | null;
  titel: string;
  beschrijving: string;
  status: Status;
  datum: string | null;
  tijd: string | null;
  herhaling: Repeat | null;
  labels: string[];
  volgorde: number;
  voltooid: string | null;
  verwijderd: string | null;
  opvolgerId: string | null;
  subtakenMee: string[];
  aangemaakt: string | null;
  gewijzigd: string | null;
  tijdstippen: Partial<Record<string, string>>;
}

export interface TakenData {
  taken: Task[];
  today: string;
  stale: boolean;
  updatedAt: string;
}

export type Changes = Partial<Pick<Task, "titel" | "beschrijving" | "status" | "datum" | "tijd" | "herhaling" | "labels" | "volgorde" | "ouderId">>;

export type TaskOperation =
  | { type: "add"; taak: Partial<Task> & Pick<Task, "id" | "titel"> }
  | { type: "update"; id: string; wijzigingen: Changes; tijdstip: string }
  | { type: "complete"; id: string; tijdstip: string; opvolgerId?: string; subtaken?: boolean }
  | { type: "reopen"; id: string; tijdstip: string }
  | { type: "delete"; id: string }
  | { type: "restore"; id: string };

export const TAKEN_URL = "/api/taken";
export const TAKEN_STREAM_URL = "/api/taken/stream";
export const TAKEN_CACHE_KEY = "northstar:taken";
export const TAKEN_PENDING_KEY = "northstar:taken-wachtend";

const nowIso = () => new Date().toISOString();

/** A new task with every field filled, as the server will store it. */
export function newTask(fields: Partial<Task> & Pick<Task, "id" | "titel">): Task {
  return {
    ouderId: null,
    beschrijving: "",
    status: "te-doen",
    datum: null,
    tijd: null,
    herhaling: null,
    labels: [],
    volgorde: Date.now(),
    voltooid: null,
    verwijderd: null,
    opvolgerId: null,
    subtakenMee: [],
    aangemaakt: null,
    gewijzigd: null,
    tijdstippen: {},
    ...fields,
  };
}

/**
 * Shows unsaved operations the way the server will apply them. Only the next occurrence of a
 * repeating task is left to the server: it arrives with the server's answer a moment later.
 */
export function applyTakenLocally(tasks: Task[], operations: TaskOperation[]): Task[] {
  let next = tasks;
  for (const operation of operations) {
    if (operation.type === "add") {
      if (next.some((task) => task.id === operation.taak.id)) continue;
      next = [...next, newTask(operation.taak)];
    } else if (operation.type === "update") {
      next = next.map((task) => {
        if (task.id !== operation.id) return task;
        const updated = { ...task, ...operation.wijzigingen };
        if (!updated.datum) updated.tijd = null;
        return updated;
      });
    } else if (operation.type === "complete") {
      const target = next.find((task) => task.id === operation.id);
      if (!target || target.status === "klaar") continue;
      const stamp = operation.tijdstip;
      next = next.map((task) => {
        if (task.id === operation.id) return { ...task, status: "klaar", voltooid: stamp };
        if (operation.subtaken && task.ouderId === operation.id && task.status !== "klaar" && !task.verwijderd) return { ...task, status: "klaar", voltooid: stamp };
        return task;
      });
    } else if (operation.type === "reopen") {
      const target = next.find((task) => task.id === operation.id);
      if (!target) continue;
      const along = new Set(target.subtakenMee);
      next = next
        .filter((task) => !(target.opvolgerId && (task.id === target.opvolgerId || task.ouderId === target.opvolgerId) && task.gewijzigd === task.aangemaakt))
        .map((task) => (task.id === operation.id || along.has(task.id) ? { ...task, status: "te-doen", voltooid: null } : task));
    } else if (operation.type === "delete") {
      const stamp = nowIso();
      next = next.map((task) => (task.id === operation.id || (task.ouderId === operation.id && !task.verwijderd) ? { ...task, verwijderd: stamp } : task));
    } else if (operation.type === "restore") {
      const target = next.find((task) => task.id === operation.id);
      if (!target?.verwijderd) continue;
      next = next.map((task) => (task.id === operation.id || (task.ouderId === operation.id && task.verwijderd === target.verwijderd) ? { ...task, verwijderd: null } : task));
    }
  }
  return next;
}

// ---------- Lists ----------

const visible = (task: Task) => !task.verwijderd;
const open = (task: Task) => visible(task) && task.status !== "klaar";

/** Within a day: tasks with a time first, by time; then the rest in your own order (BR-TAAK-17). */
export function byDayOrder(a: Task, b: Task) {
  if (a.tijd && b.tijd) return a.tijd.localeCompare(b.tijd) || a.volgorde - b.volgorde;
  if (a.tijd) return -1;
  if (b.tijd) return 1;
  return a.volgorde - b.volgorde;
}

/** Overdue = a date before today (BR-TAAK-11). */
export const isOverdue = (task: Task, today: string) => Boolean(task.datum && task.datum < today && task.status !== "klaar");

export interface TaskTree {
  roots: Task[];
  children: Map<string, Task[]>;
}

/** Subtasks under their parent, in their own order. */
export function childrenOf(tasks: Task[]) {
  const children = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!task.ouderId || !visible(task)) continue;
    const list = children.get(task.ouderId) ?? [];
    list.push(task);
    children.set(task.ouderId, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.volgorde - b.volgorde);
  return children;
}

/** A task shows in a dated list when it has the date itself; a subtask only with its own date (BR-TAAK-04). */
export function openOn(tasks: Task[], day: string) {
  return tasks.filter((task) => open(task) && task.datum === day).sort(byDayOrder);
}

export function overdue(tasks: Task[], today: string) {
  return tasks.filter((task) => open(task) && isOverdue(task, today)).sort((a, b) => (a.datum ?? "").localeCompare(b.datum ?? "") || byDayOrder(a, b));
}

/** Open top-level tasks without a date. */
export function withoutDate(tasks: Task[]) {
  return tasks.filter((task) => open(task) && !task.datum && !task.ouderId).sort((a, b) => a.volgorde - b.volgorde);
}

export function withLabel(tasks: Task[], label: string) {
  return tasks.filter((task) => open(task) && task.labels.includes(label)).sort((a, b) => (a.datum ?? "9999").localeCompare(b.datum ?? "9999") || byDayOrder(a, b));
}

export function allLabels(tasks: Task[]) {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (!open(task)) continue;
    for (const label of task.labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], LOCALE));
}

/** Completed tasks, newest first, optionally searched in title and description (BR-TAAK-18). */
export function completed(tasks: Task[], search = "") {
  const words = search.toLocaleLowerCase(LOCALE).split(/\s+/).filter(Boolean);
  return tasks
    .filter((task) => visible(task) && task.status === "klaar")
    .filter((task) => {
      const text = `${task.titel} ${task.beschrijving}`.toLocaleLowerCase(LOCALE);
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => (b.voltooid ?? "").localeCompare(a.voltooid ?? ""));
}

/** The order number between two neighbours, for dragging a task between them. */
export function orderBetween(before: Task | undefined, after: Task | undefined) {
  if (before && after) return (before.volgorde + after.volgorde) / 2;
  if (before) return before.volgorde + 1000;
  if (after) return after.volgorde - 1000;
  return Date.now();
}

/** The tasks block of the daily newsletter (BR-TAAK-19): overdue, today and the next 3 days. */
export function newsletterBlock(tasks: Task[], today: string) {
  return {
    overdue: overdue(tasks, today),
    today: openOn(tasks, today),
    days: [1, 2, 3].map((offset) => {
      const day = addDays(today, offset);
      return { day, tasks: openOn(tasks, day) };
    }),
  };
}

// ---------- Text ----------

const dayFormat = new Intl.DateTimeFormat(LOCALE, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const shortFormat = new Intl.DateTimeFormat(LOCALE, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const asDate = (day: string) => new Date(`${day}T12:00:00Z`);

export function dayTitle(day: string, today: string) {
  if (day === today) return "Vandaag";
  if (day === addDays(today, 1)) return "Morgen";
  if (day === addDays(today, -1)) return "Gisteren";
  const text = dayFormat.format(asDate(day));
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function shortDay(day: string, today: string) {
  if (day === today) return "vandaag";
  if (day === addDays(today, 1)) return "morgen";
  if (day === addDays(today, -1)) return "gisteren";
  return shortFormat.format(asDate(day));
}

export function lateText(day: string, today: string) {
  const days = Math.round((asDate(today).getTime() - asDate(day).getTime()) / 86400000);
  return days === 1 ? "1 dag te laat" : `${days} dagen te laat`;
}

export function completedText(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Brussels" }).format(new Date(iso));
}
