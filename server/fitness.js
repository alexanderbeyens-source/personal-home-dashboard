import { brusselsDate } from "../shared/taken-herhaling.js";
import { readEntries } from "./stored-list.js";

// Tab Fitness (docs/fitness.md): sessions, exercises and sets in fitness/fitness.json in the
// private data repository (northstar-data), the same way as taken/taken.json. The browser sends
// small operations, never the whole file. Every operation can arrive twice (a retry, or the
// device queue while the gym has no signal) and is applied to the newest version of the file.
// Records, charts and counters are computed in the browser (src/fitness/model.ts).

export const MAX_OPERATIONS = 50;
export const MAX_EXERCISES = 300;
export const MAX_SESSIONS = 5000;
export const MAX_SETS_PER_SESSION = 300;
export const MAX_NAME = 60;
export const DEFAULT_REST_SECONDS = 90;
export const MIN_REST_SECONDS = 15;
export const MAX_REST_SECONDS = 600;
export const MAX_KG = 1000;
export const MAX_REPS = 1000;
const MAX_ATTEMPTS = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;

/**
 * The first list of machines and exercises, used until the file exists. Fixed ids, so a set
 * logged on a starter exercise before the first save still points to the same exercise.
 * Everything here can be renamed or hidden afterwards.
 */
export const STARTER_EXERCISES = [
  ["Chest press", "Borst"],
  ["Pec fly", "Borst"],
  ["Lat pulldown", "Rug"],
  ["Seated row", "Rug"],
  ["Leg press", "Benen"],
  ["Leg extension", "Benen"],
  ["Leg curl", "Benen"],
  ["Shoulder press", "Schouders"],
  ["Biceps curl", "Armen"],
  ["Triceps pushdown", "Armen"],
  ["Abdominal crunch", "Core"],
].map(([naam, groep], index) => ({
  id: `00000000-0000-4000-8000-f17000000${String(index + 1).padStart(3, "0")}`,
  naam,
  groep,
  verborgen: false,
  tijdstip: null,
}));

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isoTime = (value) => (typeof value === "string" && ISO_TIME.test(value) && !Number.isNaN(Date.parse(value)) ? value : null);

function uuid(value, label) {
  if (typeof value !== "string" || !UUID.test(value)) throw badRequest(`Ongeldige ${label}.`);
  return value.toLowerCase();
}

function requiredTime(value, label) {
  const clean = isoTime(value);
  if (!clean) throw badRequest(`Ongeldig tijdstip voor ${label}.`);
  return clean;
}

/** One line, no control characters. */
function cleanName(value) {
  if (typeof value !== "string") throw badRequest("Geef een naam voor de oefening.");
  const clean = value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) throw badRequest("Geef een naam voor de oefening.");
  if (clean.length > MAX_NAME) throw badRequest(`Een naam mag hoogstens ${MAX_NAME} tekens lang zijn.`);
  return clean;
}

function cleanGroup(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value !== "string") throw badRequest("Ongeldige spiergroep.");
  return value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
}

/** Kilogram: 0 (body weight) to 1000, in steps of at most two decimals (1,25 kg plates). */
export function cleanKg(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > MAX_KG || Math.abs(Math.round(value * 100) - value * 100) > 1e-6) {
    throw badRequest(`Gewicht: een getal tussen 0 en ${MAX_KG} kg.`);
  }
  return Math.round(value * 100) / 100;
}

export function cleanReps(value) {
  if (!Number.isInteger(value) || value < 1 || value > MAX_REPS) throw badRequest(`Reps: een geheel getal tussen 1 en ${MAX_REPS}.`);
  return value;
}

export function cleanRest(value) {
  if (!Number.isInteger(value) || value < MIN_REST_SECONDS || value > MAX_REST_SECONDS) {
    throw badRequest(`Rusttijd: tussen ${MIN_REST_SECONDS} en ${MAX_REST_SECONDS} seconden.`);
  }
  return value;
}

export function validateExercise(input) {
  if (!isRecord(input)) throw badRequest("Ongeldige oefening.");
  return {
    id: uuid(input.id, "oefening"),
    naam: cleanName(input.naam),
    groep: cleanGroup(input.groep),
    verborgen: input.verborgen === true,
    tijdstip: isoTime(input.tijdstip),
  };
}

export function validateSet(input) {
  if (!isRecord(input)) throw badRequest("Ongeldige set.");
  return {
    id: uuid(input.id, "set"),
    oefeningId: uuid(input.oefeningId, "oefening"),
    reps: cleanReps(input.reps),
    kg: cleanKg(input.kg),
    tijd: requiredTime(input.tijd, "de set"),
    tijdstip: isoTime(input.tijdstip),
  };
}

/** `rejected` (optional) collects stored sets that do not fit, so a write can keep them. */
export function validateSession(input, rejected = []) {
  if (!isRecord(input)) throw badRequest("Ongeldige sessie.");
  const start = requiredTime(input.start, "de start");
  const einde = isoTime(input.einde);
  // A hand-edited set that does not fit is left out rather than losing the session.
  const { entries: sets, unreadable } = readEntries(Array.isArray(input.sets) ? input.sets : [], validateSet);
  rejected.push(...unreadable);
  return {
    id: uuid(input.id, "sessie"),
    // The day in Belgian time, so a late session still counts on the day it started.
    datum: brusselsDate(start),
    start,
    einde: einde && einde >= start ? einde : einde ? start : null,
    sets,
  };
}

const emptyDocument = () => ({ oefeningen: STARTER_EXERCISES.map((exercise) => ({ ...exercise })), sessies: [], instellingen: { rustSeconden: DEFAULT_REST_SECONDS, tijdstip: null } });

/**
 * { doc, unreadable }: entries that do not fit are left out of the document but kept for the next
 * write; `unreadable.sets` holds them per session id.
 */
export function readFitness(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const error = new Error("fitness.json is geen geldige JSON.");
    error.status = 502;
    throw error;
  }
  if (!isRecord(json) || !Array.isArray(json.oefeningen) || !Array.isArray(json.sessies)) {
    const error = new Error("fitness.json heeft een onverwacht formaat.");
    error.status = 502;
    throw error;
  }
  const unique = (list) => list.filter((entry, index) => list.findIndex((other) => other.id === entry.id) === index);
  const sets = new Map();
  const exercises = readEntries(json.oefeningen, validateExercise);
  const sessions = readEntries(json.sessies, (entry) => {
    const rejected = [];
    const session = validateSession(entry, rejected);
    if (rejected.length && !sets.has(session.id)) sets.set(session.id, rejected);
    return session;
  });
  let rustSeconden = DEFAULT_REST_SECONDS;
  try {
    rustSeconden = cleanRest(json.instellingen?.rustSeconden);
  } catch {
    // The default.
  }
  return {
    doc: { oefeningen: unique(exercises.entries), sessies: unique(sessions.entries), instellingen: { rustSeconden, tijdstip: isoTime(json.instellingen?.tijdstip) } },
    unreadable: { oefeningen: exercises.unreadable, sessies: sessions.unreadable, sets },
  };
}

export const parseFitness = (text) => readFitness(text).doc;

const nothingUnreadable = () => ({ oefeningen: [], sessies: [], sets: new Map() });

/**
 * Readable in a diff, but compact: one line per exercise and per session, so a year of sessions
 * stays well under the 1 MB the GitHub Contents API returns in one go (larger files are read as a
 * blob, see createFitnessService).
 */
export function serializeFitness(doc, unreadable = nothingUnreadable()) {
  const sessies = doc.sessies.map((session) => (unreadable.sets.has(session.id) ? { ...session, sets: [...session.sets, ...unreadable.sets.get(session.id)] } : session));
  const lines = (list) => list.map((entry) => `    ${JSON.stringify(entry)}`).join(",\n");
  return [
    "{",
    '  "versie": 1,',
    `  "instellingen": ${JSON.stringify(doc.instellingen)},`,
    `  "oefeningen": [\n${lines([...doc.oefeningen, ...unreadable.oefeningen])}\n  ],`,
    `  "sessies": [\n${lines([...sessies, ...unreadable.sessies])}\n  ]`,
    "}",
    "",
  ].join("\n").replace(/\[\n\n {2}\]/g, "[]");
}

const newer = (tijdstip, previous) => !previous || !tijdstip || tijdstip >= previous;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Applies a batch of operations (docs/fitness.md):
 * - oefening-add { oefening }: nothing when the id exists;
 * - oefening-update { id, naam?, groep?, verborgen?, tijdstip }: the latest device time wins;
 * - sessie-start { sessie: { id, start } }: nothing when the id exists;
 * - sessie-end { id, einde }: only an open session; sessie-reopen { id }: open again;
 * - sessie-delete { id }: gone, with its sets;
 * - set-add { sessieId, set }: nothing when the session is gone or the set exists;
 * - set-update { sessieId, id, reps?, kg?, tijdstip }: the latest device time wins;
 * - set-delete { sessieId, id };
 * - instellingen { rustSeconden, tijdstip }.
 * Returns { doc, message }; message is null when nothing changed.
 */
export function applyFitnessOperations(doc, operations) {
  if (!Array.isArray(operations) || operations.length === 0) throw badRequest("Geen wijzigingen ontvangen.");
  if (operations.length > MAX_OPERATIONS) throw badRequest(`Hoogstens ${MAX_OPERATIONS} wijzigingen tegelijk.`);
  const next = {
    oefeningen: doc.oefeningen.map((exercise) => ({ ...exercise })),
    sessies: doc.sessies.map((session) => ({ ...session, sets: session.sets.map((set) => ({ ...set })) })),
    instellingen: { ...doc.instellingen },
  };
  let changes = 0;
  const session = (id) => next.sessies.find((entry) => entry.id === id);

  for (const operation of operations) {
    if (!isRecord(operation)) throw badRequest("Ongeldige wijziging.");
    const { type } = operation;
    if (type === "oefening-add") {
      const exercise = validateExercise(operation.oefening);
      if (next.oefeningen.some((entry) => entry.id === exercise.id)) continue;
      if (next.oefeningen.length >= MAX_EXERCISES) throw badRequest(`Hoogstens ${MAX_EXERCISES} oefeningen.`);
      next.oefeningen.push({ ...exercise, verborgen: false, tijdstip: isoTime(operation.tijdstip) });
      changes += 1;
    } else if (type === "oefening-update") {
      const id = uuid(operation.id, "oefening");
      // Invalid input is refused even when the change arrives too late to count.
      const changed = {
        ...(operation.naam !== undefined ? { naam: cleanName(operation.naam) } : {}),
        ...(operation.groep !== undefined ? { groep: cleanGroup(operation.groep) } : {}),
        ...(operation.verborgen !== undefined ? { verborgen: operation.verborgen === true } : {}),
      };
      const exercise = next.oefeningen.find((entry) => entry.id === id);
      const tijdstip = isoTime(operation.tijdstip);
      if (!exercise || !newer(tijdstip, exercise.tijdstip)) continue;
      const updated = { ...exercise, ...changed, tijdstip: tijdstip ?? exercise.tijdstip };
      if (same(updated, exercise)) continue;
      Object.assign(exercise, updated);
      changes += 1;
    } else if (type === "sessie-start") {
      if (!isRecord(operation.sessie)) throw badRequest("Ongeldige sessie.");
      const started = validateSession({ id: operation.sessie.id, start: operation.sessie.start });
      if (session(started.id)) continue;
      if (next.sessies.length >= MAX_SESSIONS) throw badRequest(`Hoogstens ${MAX_SESSIONS} sessies.`);
      next.sessies.push(started);
      changes += 1;
    } else if (type === "sessie-end") {
      const target = session(uuid(operation.id, "sessie"));
      const einde = requiredTime(operation.einde, "het einde");
      if (!target || target.einde) continue;
      target.einde = einde >= target.start ? einde : target.start;
      changes += 1;
    } else if (type === "sessie-reopen") {
      const target = session(uuid(operation.id, "sessie"));
      if (!target || !target.einde) continue;
      target.einde = null;
      changes += 1;
    } else if (type === "sessie-delete") {
      const id = uuid(operation.id, "sessie");
      if (!session(id)) continue;
      next.sessies = next.sessies.filter((entry) => entry.id !== id);
      changes += 1;
    } else if (type === "set-add") {
      const target = session(uuid(operation.sessieId, "sessie"));
      const set = validateSet(operation.set);
      // The session was deleted on another device meanwhile: the set goes nowhere.
      if (!target || target.sets.some((entry) => entry.id === set.id)) continue;
      if (target.sets.length >= MAX_SETS_PER_SESSION) throw badRequest(`Hoogstens ${MAX_SETS_PER_SESSION} sets per sessie.`);
      target.sets.push({ ...set, tijdstip: null });
      target.sets.sort((a, b) => a.tijd.localeCompare(b.tijd));
      changes += 1;
    } else if (type === "set-update") {
      const target = session(uuid(operation.sessieId, "sessie"));
      const id = uuid(operation.id, "set");
      const changed = {
        ...(operation.reps !== undefined ? { reps: cleanReps(operation.reps) } : {}),
        ...(operation.kg !== undefined ? { kg: cleanKg(operation.kg) } : {}),
      };
      const set = target?.sets.find((entry) => entry.id === id);
      const tijdstip = isoTime(operation.tijdstip);
      if (!set || !newer(tijdstip, set.tijdstip)) continue;
      const updated = { ...set, ...changed, tijdstip: tijdstip ?? set.tijdstip };
      if (same(updated, set)) continue;
      Object.assign(set, updated);
      changes += 1;
    } else if (type === "set-delete") {
      const target = session(uuid(operation.sessieId, "sessie"));
      const id = uuid(operation.id, "set");
      if (!target?.sets.some((entry) => entry.id === id)) continue;
      target.sets = target.sets.filter((entry) => entry.id !== id);
      changes += 1;
    } else if (type === "instellingen") {
      const rustSeconden = cleanRest(operation.rustSeconden);
      const tijdstip = isoTime(operation.tijdstip);
      if (!newer(tijdstip, next.instellingen.tijdstip) || rustSeconden === next.instellingen.rustSeconden) continue;
      next.instellingen = { rustSeconden, tijdstip: tijdstip ?? next.instellingen.tijdstip };
      changes += 1;
    } else {
      throw badRequest("Onbekende wijziging.");
    }
  }

  if (changes === 0) return { doc, message: null };
  next.sessies.sort((a, b) => a.start.localeCompare(b.start));
  return { doc: next, message: `Fitness bijgewerkt via Northstar (${changes} ${changes === 1 ? "wijziging" : "wijzigingen"})` };
}

export function fitnessConfigFromEnv(env) {
  const token = env.GITHUB_DATA_TOKEN?.trim();
  const repo = env.GITHUB_DATA_REPO?.trim();
  if (!token || !repo) return null;
  const path = env.GITHUB_DATA_FITNESS_PATH?.trim() || "fitness/fitness.json";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.json$/.test(path)) {
    const error = new Error("De fitnesskoppeling is ongeldig ingesteld.");
    error.status = 500;
    error.kind = "config";
    error.code = "invalid_config";
    error.reason = "invalid-repo";
    throw error;
  }
  return { token, repo, path };
}

/**
 * github(method, body?) returns { status, json } for the configured file (Contents API);
 * blob(sha) returns { status, json } for a git blob (files over 1 MB).
 */
export function createFitnessService({ github, blob, now = () => Date.now(), ttlMs = 60 * 1000 }) {
  let cache = null;
  let inFlight = null;
  let writes = 0;

  function upstream(status) {
    const error = new Error("GitHub returned an error status.");
    error.status = 502;
    error.upstreamStatus = status;
    return error;
  }

  async function readFile() {
    const { status, json } = await github("GET");
    // No file yet: the starter list, and the first change creates the file.
    if (status === 404) return { doc: emptyDocument(), unreadable: nothingUnreadable(), sha: null };
    if (status !== 200 || typeof json?.sha !== "string") throw upstream(status);
    let content = typeof json.content === "string" ? json.content : "";
    if (!content && json.size > 0) {
      const large = await blob(json.sha);
      if (large.status !== 200 || typeof large.json?.content !== "string") throw upstream(large.status);
      content = large.json.content;
    }
    return { ...readFitness(Buffer.from(content, "base64").toString("utf8")), sha: json.sha };
  }

  function publish(doc) {
    const value = { fitness: doc, today: brusselsDate(now()), stale: false, updatedAt: new Date(now()).toISOString() };
    cache = { value, expiresAt: now() + ttlMs };
    return value;
  }

  async function get({ refresh = false } = {}) {
    if (!refresh && cache && cache.expiresAt > now() && cache.value.today === brusselsDate(now())) return cache.value;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const started = writes;
      try {
        const { doc } = await readFile();
        // A write finished while this read was on its way: what was read may be older.
        return writes !== started ? cache.value : publish(doc);
      } catch (error) {
        if (cache) return { ...cache.value, stale: true };
        throw error;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  // Writes one at a time, so the server never races itself for the same sha.
  let queue = Promise.resolve();
  function apply(operations) {
    const run = queue.then(async () => {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const file = await readFile();
        const result = applyFitnessOperations(file.doc, operations);
        if (!result.message) return publish(file.doc);
        const { status } = await github("PUT", {
          message: result.message,
          content: Buffer.from(serializeFitness(result.doc, file.unreadable), "utf8").toString("base64"),
          ...(file.sha ? { sha: file.sha } : {}),
        });
        if (status === 200 || status === 201) {
          writes += 1;
          return publish(result.doc);
        }
        if (status !== 409 && status !== 422) throw upstream(status);
      }
      const error = new Error("De fitnessgegevens werden tegelijk gewijzigd; probeer opnieuw.");
      error.status = 409;
      throw error;
    });
    queue = run.catch(() => {});
    return run;
  }

  return { get, apply };
}
