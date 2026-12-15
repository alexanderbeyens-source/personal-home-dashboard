// Week planning for the tab Recepten (docs/recepten.md §14), stored as recepten/weekplanning.json
// in the private data repository: one item per planned dish, on a date (not per week) so moving
// and copying stay simple.
//
// The browser sends small operations, never the whole planning. Each one has its own id and can
// safely arrive twice (a retry after a lost answer, or the offline queue): the server applies it
// to the newest version of the file (commitFile with the sha check), so two devices never
// overwrite each other.

export const MOMENTS = ["ontbijt", "lunch", "diner", "snack"];
export const VERSIONS = ["origineel", "gezonder"];
export const MAX_OPERATIONS = 50;
/** Items older than this are dropped when the planning is written, so the file stays small. */
export const KEEP_DAYS = 26 * 7;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

function id(value, label) {
  if (typeof value !== "string" || !UUID.test(value)) throw badRequest(`Ongeldig ${label}.`);
  return value.toLowerCase();
}

/** A real calendar date "JJJJ-MM-DD". */
export function validDate(value) {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function date(value) {
  if (!validDate(value)) throw badRequest("Ongeldige datum.");
  return value;
}

function moment(value) {
  if (!MOMENTS.includes(value)) throw badRequest("Kies ontbijt, lunch, diner of snack.");
  return value;
}

/** Portions: more than 0, at most 20, one decimal (½ portion is fine). */
function portions(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 20 || Math.round(value * 10) !== value * 10) {
    throw badRequest("Porties: een getal tussen 0,5 en 20.");
  }
  return value;
}

function time(value) {
  return typeof value === "string" && ISO_TIME.test(value) ? value : null;
}

export function validatePlanItem(input) {
  if (!isRecord(input)) throw badRequest("Ongeldig item in de weekplanning.");
  return {
    id: id(input.id, "item"),
    datum: date(input.datum),
    moment: moment(input.moment),
    receptId: id(input.receptId, "recept"),
    porties: portions(input.porties),
    versie: VERSIONS.includes(input.versie) ? input.versie : "origineel",
    gewijzigd: time(input.gewijzigd),
    // The device time of the last change (BR-REC-65); compared only with other device times, so
    // a phone clock that runs a few minutes behind the server never throws a change away.
    tijdstip: time(input.tijdstip),
    door: typeof input.door === "string" && input.door.length <= 80 ? input.door : null,
  };
}

const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
const newer = (tijdstip, previous) => !previous || !tijdstip || tijdstip >= previous;

/**
 * Applies a batch of operations (BR-REC-63..67):
 * - add { item, overslaanAlsBestaat? }: nothing when the id exists; with overslaanAlsBestaat (copying
 *   a week) also nothing when the same recipe is already planned on that day and moment;
 * - update { id, datum?, moment?, porties?, versie?, tijdstip }: the latest change wins; an item
 *   that was deleted in the meantime stays deleted;
 * - delete { id }: nothing when it is gone already.
 * Returns the new list and a commit message, or message null when nothing changed.
 */
export function applyPlanOperations(items, operations, nowIso, today) {
  if (!Array.isArray(operations) || operations.length === 0) throw badRequest("Geen wijzigingen ontvangen.");
  if (operations.length > MAX_OPERATIONS) throw badRequest(`Hoogstens ${MAX_OPERATIONS} wijzigingen tegelijk.`);
  let next = [...items];
  let changes = 0;
  for (const operation of operations) {
    if (!isRecord(operation)) throw badRequest("Ongeldige wijziging.");
    if (operation.type === "add") {
      const item = validatePlanItem(operation.item);
      if (next.some((existing) => existing.id === item.id)) continue;
      if (operation.overslaanAlsBestaat === true && next.some((existing) => existing.receptId === item.receptId && existing.datum === item.datum && existing.moment === item.moment)) continue;
      next.push({ ...item, gewijzigd: nowIso, tijdstip: null });
      changes += 1;
    } else if (operation.type === "update") {
      const target = id(operation.id, "item");
      // Invalid input is refused even when the change arrives too late to count.
      const changed = {
        ...(operation.datum !== undefined ? { datum: date(operation.datum) } : {}),
        ...(operation.moment !== undefined ? { moment: moment(operation.moment) } : {}),
        ...(operation.porties !== undefined ? { porties: portions(operation.porties) } : {}),
        ...(operation.versie !== undefined ? { versie: VERSIONS.includes(operation.versie) ? operation.versie : "origineel" } : {}),
      };
      const index = next.findIndex((existing) => existing.id === target);
      if (index < 0) continue;
      const current = next[index];
      const tijdstip = time(operation.tijdstip);
      if (!newer(tijdstip, current.tijdstip)) continue;
      const updated = { ...current, ...changed };
      if (JSON.stringify({ ...updated, gewijzigd: null }) === JSON.stringify({ ...current, gewijzigd: null })) continue;
      next[index] = { ...updated, gewijzigd: nowIso, tijdstip: tijdstip ?? current.tijdstip };
      changes += 1;
    } else if (operation.type === "delete") {
      const target = id(operation.id, "item");
      if (!next.some((existing) => existing.id === target)) continue;
      next = next.filter((existing) => existing.id !== target);
      changes += 1;
    } else {
      throw badRequest("Onbekende wijziging.");
    }
  }
  // Old weeks are dropped while writing anyway (a change is committed, so this costs nothing extra).
  const oldest = addDays(today, -KEEP_DAYS);
  const pruned = next.filter((item) => item.datum >= oldest);
  if (changes === 0) return { items, message: null };
  pruned.sort((a, b) => a.datum.localeCompare(b.datum) || MOMENTS.indexOf(a.moment) - MOMENTS.indexOf(b.moment) || a.id.localeCompare(b.id));
  return { items: pruned, message: `Weekplanning bijgewerkt via Northstar (${changes} ${changes === 1 ? "wijziging" : "wijzigingen"})` };
}

export function serializePlan(items) {
  return `${JSON.stringify({ version: 1, items }, null, 2)}\n`;
}
