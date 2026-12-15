// Shopping list and shared settings for the tab Recepten (docs/recepten.md §15), stored as
// recepten/boodschappen.json and recepten/instellingen.json in the private data repository.
//
// Like the week planning (planning.js), the browser sends small operations, never the whole list.
// Each one can safely arrive twice, and the server applies it to the newest version of the file
// (commitFile with the sha check): one device ticking off "melk" while another adds "brood" keeps
// both, and "clear the list" only removes the lines that device saw.

import { validateRules, validateThreshold } from "./healthier.js";

export const CATEGORIES = ["groenten-fruit", "vlees-vis", "zuivel-eieren", "brood", "droge-voeding", "conserven", "diepvries", "kruiden-sauzen", "huishouden", "overige"];
export const KINDS = ["planning", "recept", "maken", "los"];
export const MOMENTS = ["ontbijt", "lunch", "diner", "snack"];
export const MAX_OPERATIONS = 50;
export const MAX_ITEMS = 300;
export const MAX_CONTRIBUTIONS = 40;
export const MAX_PANTRY = 200;
export const MAX_SETTINGS = 600;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const time = (value) => (typeof value === "string" && ISO_TIME.test(value) ? value : null);
const newer = (tijdstip, previous) => !previous || !tijdstip || tijdstip >= previous;

function id(value, label = "lijn") {
  if (typeof value !== "string" || !UUID.test(value)) throw badRequest(`Ongeldige ${label}.`);
  return value.toLowerCase();
}

function text(value, max, label, { required = false } = {}) {
  if (value === null || value === undefined || value === "") {
    if (required) throw badRequest(`${label} ontbreekt.`);
    return null;
  }
  if (typeof value !== "string") throw badRequest(`Ongeldige ${label.toLowerCase()}.`);
  const clean = value.replace(/\s+/g, " ").trim();
  if (required && !clean) throw badRequest(`${label} ontbreekt.`);
  if (clean.length > max) throw badRequest(`${label}: hoogstens ${max} tekens.`);
  return clean || null;
}

function category(value) {
  if (!CATEGORIES.includes(value)) throw badRequest("Onbekende winkelcategorie.");
  return value;
}

function amount(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 100000) throw badRequest("Ongeldige hoeveelheid.");
  return Math.round(value * 1000) / 1000;
}

/** What one recipe (on one day) or one loose entry adds to a line. */
export function validateContribution(input) {
  if (!isRecord(input)) throw badRequest("Ongeldige bijdrage.");
  const soort = KINDS.includes(input.soort) ? input.soort : null;
  if (!soort) throw badRequest("Ongeldige bijdrage.");
  return {
    // soort + recipe + day + moment + ingredient: the same recipe on the same day is never added twice.
    sleutel: text(input.sleutel, 200, "Sleutel", { required: true }),
    soort,
    receptId: input.receptId ? id(input.receptId, "recept") : null,
    titel: text(input.titel, 120, "Titel"),
    datum: typeof input.datum === "string" && DATE.test(input.datum) ? input.datum : null,
    moment: MOMENTS.includes(input.moment) ? input.moment : null,
    hoeveelheid: amount(input.hoeveelheid),
    eenheid: text(input.eenheid, 20, "Eenheid"),
    tekst: text(input.tekst, 200, "Tekst") ?? "",
    optioneel: input.optioneel === true,
    omgerekend: input.omgerekend === true,
  };
}

export function validateShoppingItem(input) {
  if (!isRecord(input)) throw badRequest("Ongeldige lijn op de boodschappenlijst.");
  const bijdragen = Array.isArray(input.bijdragen) ? input.bijdragen : [];
  if (bijdragen.length > MAX_CONTRIBUTIONS) throw badRequest(`Hoogstens ${MAX_CONTRIBUTIONS} recepten per lijn.`);
  return {
    id: id(input.id),
    key: text(input.key, 80, "Sleutel"),
    naam: text(input.naam, 80, "Naam", { required: true }),
    categorie: category(input.categorie),
    categorieHerkomst: input.categorieHerkomst === "handmatig" ? "handmatig" : "geschat",
    afgevinkt: input.afgevinkt === true,
    gewijzigd: time(input.gewijzigd),
    tijdstip: time(input.tijdstip),
    door: typeof input.door === "string" && input.door.length <= 80 ? input.door : null,
    bijdragen: bijdragen.map(validateContribution),
  };
}

/**
 * Applies a batch of operations (BR-REC-69..75):
 * - add { item }: nothing when the id exists. Contributions that are on the list already (same
 *   sleutel) are dropped; when an unchecked line with the same key exists, the rest joins that line
 *   (so two devices adding "ui" end with one line); a checked line is left alone (it is in the cart).
 * - check { id, afgevinkt, tijdstip }: the latest tap wins.
 * - update { id, naam?, categorie?, tijdstip }: the latest change wins; a category becomes "handmatig".
 * - delete { id }, deleteMany { ids }: only those lines, whatever else was added meanwhile.
 * A line that is gone stays gone: later taps on it are ignored.
 */
export function applyShoppingOperations(items, operations, nowIso) {
  if (!Array.isArray(operations) || operations.length === 0) throw badRequest("Geen wijzigingen ontvangen.");
  if (operations.length > MAX_OPERATIONS) throw badRequest(`Hoogstens ${MAX_OPERATIONS} wijzigingen tegelijk.`);
  let next = items.map((item) => ({ ...item }));
  let changes = 0;
  for (const operation of operations) {
    if (!isRecord(operation)) throw badRequest("Ongeldige wijziging.");
    if (operation.type === "add") {
      const item = validateShoppingItem(operation.item);
      if (next.some((existing) => existing.id === item.id)) continue;
      const known = new Set(next.flatMap((existing) => existing.bijdragen.map((entry) => entry.sleutel)));
      const fresh = item.bijdragen.filter((entry) => !known.has(entry.sleutel));
      if (item.bijdragen.length > 0 && fresh.length === 0) continue;
      const target = item.key ? next.findIndex((existing) => existing.key === item.key && !existing.afgevinkt) : -1;
      if (target >= 0) {
        if (next[target].bijdragen.length + fresh.length > MAX_CONTRIBUTIONS) throw badRequest(`Hoogstens ${MAX_CONTRIBUTIONS} recepten per lijn.`);
        next[target] = { ...next[target], bijdragen: [...next[target].bijdragen, ...fresh], gewijzigd: nowIso };
      } else {
        if (next.length >= MAX_ITEMS) throw badRequest(`De lijst is vol (${MAX_ITEMS} lijnen).`);
        next.push({ ...item, bijdragen: fresh, afgevinkt: false, gewijzigd: nowIso, tijdstip: null });
      }
      changes += 1;
    } else if (operation.type === "check") {
      const target = id(operation.id);
      if (typeof operation.afgevinkt !== "boolean") throw badRequest("Ongeldige wijziging.");
      const index = next.findIndex((existing) => existing.id === target);
      if (index < 0) continue;
      const current = next[index];
      const tijdstip = time(operation.tijdstip);
      if (!newer(tijdstip, current.tijdstip) || current.afgevinkt === operation.afgevinkt) continue;
      const door = typeof operation.door === "string" && operation.door.length <= 80 ? operation.door : current.door;
      next[index] = { ...current, afgevinkt: operation.afgevinkt, gewijzigd: nowIso, tijdstip: tijdstip ?? current.tijdstip, door };
      changes += 1;
    } else if (operation.type === "update") {
      const target = id(operation.id);
      const changed = {
        ...(operation.naam !== undefined ? { naam: text(operation.naam, 80, "Naam", { required: true }) } : {}),
        ...(operation.categorie !== undefined ? { categorie: category(operation.categorie), categorieHerkomst: "handmatig" } : {}),
      };
      const index = next.findIndex((existing) => existing.id === target);
      if (index < 0) continue;
      const current = next[index];
      const tijdstip = time(operation.tijdstip);
      if (!newer(tijdstip, current.tijdstip)) continue;
      const updated = { ...current, ...changed };
      if (JSON.stringify(updated) === JSON.stringify(current)) continue;
      next[index] = { ...updated, gewijzigd: nowIso, tijdstip: tijdstip ?? current.tijdstip };
      changes += 1;
    } else if (operation.type === "delete" || operation.type === "deleteMany") {
      const list = operation.type === "delete" ? [operation.id] : operation.ids;
      if (!Array.isArray(list) || list.length > MAX_ITEMS) throw badRequest("Ongeldige wijziging.");
      const targets = new Set(list.map((value) => id(value)));
      const kept = next.filter((existing) => !targets.has(existing.id));
      if (kept.length === next.length) continue;
      next = kept;
      changes += 1;
    } else {
      throw badRequest("Onbekende wijziging.");
    }
  }
  if (changes === 0) return { items, message: null };
  return { items: next, message: `Boodschappenlijst bijgewerkt via Northstar (${changes} ${changes === 1 ? "wijziging" : "wijzigingen"})` };
}

export function serializeShopping(items) {
  return `${JSON.stringify({ version: 1, items }, null, 2)}\n`;
}

// ---------- Shared settings (instellingen.json) ----------
// A list of small entries, so every change touches only its own entry:
// { id: "basisvoorraad", waarde: ["zout", …] } and { id: "categorie:feta", waarde: "zuivel-eieren" }.

const word = (value) => text(value, 60, "Ingrediënt", { required: true }).toLowerCase();

export function validateSetting(input) {
  if (!isRecord(input) || typeof input.id !== "string") throw badRequest("Ongeldige instelling.");
  if (input.id === "basisvoorraad") {
    if (!Array.isArray(input.waarde) || input.waarde.length > MAX_PANTRY) throw badRequest(`Basisvoorraad: hoogstens ${MAX_PANTRY} ingrediënten.`);
    return { id: "basisvoorraad", waarde: [...new Set(input.waarde.map(word))] };
  }
  // Fase 2 (gezondere variant): the forbidden swaps and the portion threshold (BR-REC-80, BR-REC-81).
  if (input.id === "verbodenRuilingen") return { id: "verbodenRuilingen", waarde: validateRules(input.waarde) };
  if (input.id === "portieDrempelKcal") return { id: "portieDrempelKcal", waarde: validateThreshold(input.waarde) };
  if (input.id.startsWith("categorie:")) {
    const key = word(input.id.slice("categorie:".length));
    return { id: `categorie:${key}`, waarde: category(input.waarde) };
  }
  throw badRequest("Onbekende instelling.");
}

/**
 * - setPantry { lijst }: replaces the pantry (it is edited as one list).
 * - setCategory { key, categorie | null }: remembers (or forgets) the shop category of an ingredient.
 * - setForbidden { regels }: replaces the forbidden swaps of "Gezonder maken".
 * - setThreshold { kcal }: above this many kcal per portion, a smaller portion may be proposed.
 */
export function applySettingsOperations(entries, operations) {
  if (!Array.isArray(operations) || operations.length === 0) throw badRequest("Geen wijzigingen ontvangen.");
  if (operations.length > MAX_OPERATIONS) throw badRequest(`Hoogstens ${MAX_OPERATIONS} wijzigingen tegelijk.`);
  let next = [...entries];
  let changes = 0;
  const put = (entry) => {
    const index = next.findIndex((existing) => existing.id === entry.id);
    if (index >= 0 && JSON.stringify(next[index]) === JSON.stringify(entry)) return;
    if (index >= 0) next[index] = entry;
    else {
      if (next.length >= MAX_SETTINGS) throw badRequest("Te veel instellingen.");
      next.push(entry);
    }
    changes += 1;
  };
  for (const operation of operations) {
    if (!isRecord(operation)) throw badRequest("Ongeldige wijziging.");
    if (operation.type === "setPantry") {
      put(validateSetting({ id: "basisvoorraad", waarde: operation.lijst }));
    } else if (operation.type === "setForbidden") {
      put(validateSetting({ id: "verbodenRuilingen", waarde: operation.regels }));
    } else if (operation.type === "setThreshold") {
      put(validateSetting({ id: "portieDrempelKcal", waarde: operation.kcal }));
    } else if (operation.type === "setCategory") {
      const key = word(operation.key);
      if (operation.categorie === null) {
        const kept = next.filter((existing) => existing.id !== `categorie:${key}`);
        if (kept.length !== next.length) changes += 1;
        next = kept;
      } else {
        put(validateSetting({ id: `categorie:${key}`, waarde: operation.categorie }));
      }
    } else {
      throw badRequest("Onbekende wijziging.");
    }
  }
  if (changes === 0) return { entries, message: null };
  next.sort((a, b) => (a.id === "basisvoorraad" ? -1 : b.id === "basisvoorraad" ? 1 : a.id.localeCompare(b.id)));
  return { entries: next, message: "Recepten-instellingen bijgewerkt via Northstar" };
}

export function serializeSettings(entries) {
  return `${JSON.stringify({ version: 1, instellingen: entries }, null, 2)}\n`;
}
