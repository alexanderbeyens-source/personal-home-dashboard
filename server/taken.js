import { createHash } from "node:crypto";
import { brusselsDate, cleanRule, isDate, nextOccurrence } from "../shared/taken-herhaling.js";
import { readEntries } from "./stored-list.js";

// Tab Taken (docs/taken.md): personal tasks in taken/taken.json in the private data repository
// (northstar-data). The browser sends small operations, never the whole list. Every operation
// can arrive twice (a retry, or the device queue) and is applied to the newest version of the
// file, so two devices never overwrite each other. Per field the latest device time wins
// (BR-TAAK-13). After every write the new list is pushed to the other open devices (see
// createTaskStream in this file and /api/taken/stream in index.js).

export const STATUSES = ["te-doen", "bezig", "klaar"];
export const MAX_OPERATIONS = 50;
export const MAX_TASKS = 5000;
export const MAX_TITLE = 500;
export const MAX_DESCRIPTION = 10000;
export const MAX_LABELS = 20;
/** Deleted tasks stay this long so "Ongedaan maken" and the device queue still find them (BR-TAAK-16). */
export const KEEP_DELETED_DAYS = 30;
const MAX_ATTEMPTS = 3;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
export const LABEL = /^[a-z0-9][a-z0-9-]{0,39}$/;
const EDITABLE = ["titel", "beschrijving", "status", "datum", "tijd", "herhaling", "labels", "volgorde", "ouderId"];

function badRequest(message) {
  const error = new Error(message);
  error.status = 400;
  return error;
}

const isRecord = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const isoTime = (value) => (typeof value === "string" && ISO_TIME.test(value) ? value : null);

function uuid(value, label = "taak") {
  if (typeof value !== "string" || !UUID.test(value)) throw badRequest(`Ongeldige ${label}.`);
  return value.toLowerCase();
}

/** One line, no control characters. */
function cleanTitle(value) {
  if (typeof value !== "string") throw badRequest("Geef een titel.");
  const clean = value.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  if (!clean) throw badRequest("Geef een titel.");
  if (clean.length > MAX_TITLE) throw badRequest(`Een titel mag hoogstens ${MAX_TITLE} tekens lang zijn.`);
  return clean;
}

function cleanDescription(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value !== "string") throw badRequest("Ongeldige beschrijving.");
  const clean = value.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, "");
  if (clean.length > MAX_DESCRIPTION) throw badRequest(`Een beschrijving mag hoogstens ${MAX_DESCRIPTION} tekens lang zijn.`);
  return clean.trim() ? clean : "";
}

function cleanStatus(value) {
  if (!STATUSES.includes(value)) throw badRequest("Kies te doen, bezig of klaar.");
  return value;
}

function cleanDate(value) {
  if (value === null || value === undefined || value === "") return null;
  if (!isDate(value)) throw badRequest("Ongeldige datum.");
  return value;
}

function cleanTime(value) {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || !TIME.test(value)) throw badRequest("Ongeldig tijdstip.");
  return value;
}

function cleanRepeat(value) {
  if (value === null || value === undefined) return null;
  if (!isRecord(value)) throw badRequest("Ongeldige herhaling.");
  const regel = cleanRule(value.regel);
  if (!regel) throw badRequest("Ongeldige herhaling.");
  const tekst = typeof value.tekst === "string" ? value.tekst.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  return { tekst, regel };
}

function cleanLabels(value) {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_LABELS) throw badRequest(`Hoogstens ${MAX_LABELS} labels per taak.`);
  const labels = value.map((label) => (typeof label === "string" ? label.trim().toLowerCase().replace(/^@/, "") : ""));
  if (!labels.every((label) => LABEL.test(label))) throw badRequest("Een label bestaat uit kleine letters, cijfers en koppeltekens.");
  return [...new Set(labels)];
}

// The browser starts a new task's order at Date.now() (milliseconds, about 1.8e12 in 2026), so the
// limit must stay far above that; 1e15 is still exact for halves when dragging between neighbours.
function cleanOrder(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || Math.abs(value) > 1e15) throw badRequest("Ongeldige volgorde.");
  return value;
}

/** Validates a stored or new task. Unknown fields are dropped. */
export function validateTask(input) {
  if (!isRecord(input)) throw badRequest("Ongeldige taak.");
  const datum = cleanDate(input.datum);
  const tijdstippen = {};
  if (isRecord(input.tijdstippen)) {
    for (const field of EDITABLE) {
      const value = isoTime(input.tijdstippen[field]);
      if (value) tijdstippen[field] = value;
    }
  }
  const status = cleanStatus(input.status ?? "te-doen");
  return {
    id: uuid(input.id),
    ouderId: input.ouderId === null || input.ouderId === undefined ? null : uuid(input.ouderId, "hoofdtaak"),
    titel: cleanTitle(input.titel),
    beschrijving: cleanDescription(input.beschrijving),
    status,
    datum,
    // A time only goes with a date (BR-TAAK-10).
    tijd: datum ? cleanTime(input.tijd) : null,
    herhaling: cleanRepeat(input.herhaling),
    labels: cleanLabels(input.labels),
    volgorde: input.volgorde === undefined ? 0 : cleanOrder(input.volgorde),
    voltooid: status === "klaar" ? isoTime(input.voltooid) : null,
    verwijderd: isoTime(input.verwijderd),
    opvolgerId: input.opvolgerId ? uuid(input.opvolgerId, "opvolger") : null,
    subtakenMee: Array.isArray(input.subtakenMee) ? input.subtakenMee.filter((id) => typeof id === "string" && UUID.test(id)).slice(0, 200) : [],
    aangemaakt: isoTime(input.aangemaakt),
    gewijzigd: isoTime(input.gewijzigd),
    tijdstippen,
  };
}

/** { tasks, unreadable }: lines that do not fit are left out of the list but kept for the next write. */
export function readTasks(text) {
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    const error = new Error("taken.json is geen geldige JSON.");
    error.status = 502;
    throw error;
  }
  if (!isRecord(json) || !Array.isArray(json.taken)) {
    const error = new Error("taken.json heeft een onverwacht formaat.");
    error.status = 502;
    throw error;
  }
  const { entries, unreadable } = readEntries(json.taken, validateTask);
  return { tasks: entries, unreadable };
}

export const parseTasks = (text) => readTasks(text).tasks;

export function serializeTasks(tasks, unreadable = []) {
  return `${JSON.stringify({ versie: 1, taken: [...tasks, ...unreadable] }, null, 2)}\n`;
}

/** A stable id for a copied subtask of a new occurrence, so a retried operation makes the same copy. */
export function derivedId(base, other) {
  const hex = createHash("sha256").update(`${base}\n${other}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${((parseInt(hex[16], 16) & 3) | 8).toString(16)}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const newer = (tijdstip, previous) => !previous || !tijdstip || tijdstip >= previous;
const daysAgo = (iso, nowIso) => (Date.parse(nowIso) - Date.parse(iso)) / 86400000;

/**
 * Applies a batch of operations (docs/taken.md, BR-TAAK-01..17):
 * - add { taak }: nothing when the id exists; a subtask needs a parent that is no subtask;
 * - update { id, wijzigingen, tijdstip }: per field the latest device time wins; status "klaar" only via complete;
 * - complete { id, tijdstip, opvolgerId?, subtaken? }: status klaar; with a repeat rule a new
 *   occurrence (with fresh copies of the subtasks); with subtaken also the open subtasks;
 * - reopen { id, tijdstip }: undoes complete, including an untouched next occurrence;
 * - delete { id }: marks the task and its subtasks as deleted; restore { id } brings them back.
 * Returns { tasks, message }; message is null when nothing changed.
 */
export function applyTaskOperations(tasks, operations, nowIso, today = brusselsDate(nowIso)) {
  if (!Array.isArray(operations) || operations.length === 0) throw badRequest("Geen wijzigingen ontvangen.");
  if (operations.length > MAX_OPERATIONS) throw badRequest(`Hoogstens ${MAX_OPERATIONS} wijzigingen tegelijk.`);
  let next = tasks.map((task) => ({ ...task }));
  const byId = () => new Map(next.map((task) => [task.id, task]));
  let changes = 0;
  const touch = (task) => {
    task.gewijzigd = nowIso;
    changes += 1;
  };

  for (const operation of operations) {
    if (!isRecord(operation)) throw badRequest("Ongeldige wijziging.");
    const index = byId();
    if (operation.type === "add") {
      const task = validateTask(operation.taak);
      if (index.has(task.id)) continue;
      if (task.ouderId) {
        const parent = index.get(task.ouderId);
        // The parent was deleted on another device meanwhile: the subtask goes nowhere.
        if (!parent || parent.verwijderd) continue;
        if (parent.ouderId) throw badRequest("Een subtaak kan zelf geen subtaken hebben.");
      }
      if (task.status === "klaar") throw badRequest("Een nieuwe taak kan niet al klaar zijn.");
      if (next.length >= MAX_TASKS) throw badRequest(`Hoogstens ${MAX_TASKS} taken.`);
      next.push({ ...task, voltooid: null, verwijderd: null, opvolgerId: null, subtakenMee: [], aangemaakt: nowIso, gewijzigd: nowIso, tijdstippen: {} });
      changes += 1;
    } else if (operation.type === "update") {
      const task = index.get(uuid(operation.id));
      if (!isRecord(operation.wijzigingen)) throw badRequest("Ongeldige wijziging.");
      const input = operation.wijzigingen;
      // Invalid input is refused even when the change arrives too late to count.
      const changed = {};
      if (input.titel !== undefined) changed.titel = cleanTitle(input.titel);
      if (input.beschrijving !== undefined) changed.beschrijving = cleanDescription(input.beschrijving);
      if (input.status !== undefined) {
        changed.status = cleanStatus(input.status);
        if (changed.status === "klaar") throw badRequest("Vink een taak af om ze klaar te zetten.");
      }
      if (input.datum !== undefined) changed.datum = cleanDate(input.datum);
      if (input.tijd !== undefined) changed.tijd = cleanTime(input.tijd);
      if (input.herhaling !== undefined) changed.herhaling = cleanRepeat(input.herhaling);
      if (input.labels !== undefined) changed.labels = cleanLabels(input.labels);
      if (input.volgorde !== undefined) changed.volgorde = cleanOrder(input.volgorde);
      if (input.ouderId !== undefined) changed.ouderId = input.ouderId === null ? null : uuid(input.ouderId, "hoofdtaak");
      if (!task) continue;
      if (changed.ouderId) {
        const parent = index.get(changed.ouderId);
        if (!parent || parent.verwijderd || parent.id === task.id) continue;
        if (parent.ouderId) throw badRequest("Een subtaak kan zelf geen subtaken hebben.");
        if (next.some((other) => other.ouderId === task.id && !other.verwijderd)) throw badRequest("Een taak met subtaken kan geen subtaak worden.");
      }
      const tijdstip = isoTime(operation.tijdstip);
      let any = false;
      for (const [field, value] of Object.entries(changed)) {
        if (!newer(tijdstip, task.tijdstippen[field])) continue;
        if (JSON.stringify(task[field]) !== JSON.stringify(value)) {
          task[field] = value;
          any = true;
        }
        if (tijdstip) task.tijdstippen = { ...task.tijdstippen, [field]: tijdstip };
      }
      if (task.status !== "klaar") task.voltooid = null;
      if (!task.datum) task.tijd = null;
      if (any) touch(task);
    } else if (operation.type === "complete") {
      const task = index.get(uuid(operation.id));
      const opvolgerId = operation.opvolgerId ? uuid(operation.opvolgerId, "opvolger") : null;
      if (!task || task.verwijderd || task.status === "klaar") continue;
      const tijdstip = isoTime(operation.tijdstip);
      task.status = "klaar";
      task.voltooid = nowIso;
      if (tijdstip) task.tijdstippen = { ...task.tijdstippen, status: tijdstip };
      const children = next.filter((other) => other.ouderId === task.id && !other.verwijderd);
      task.subtakenMee = [];
      if (operation.subtaken === true) {
        for (const child of children.filter((other) => other.status !== "klaar")) {
          child.status = "klaar";
          child.voltooid = nowIso;
          child.gewijzigd = nowIso;
          task.subtakenMee.push(child.id);
        }
      }
      if (task.herhaling && opvolgerId && !index.has(opvolgerId)) {
        const datum = nextOccurrence(task.herhaling.regel, { datum: task.datum, voltooid: brusselsDate(nowIso), today });
        if (datum) {
          next.push({
            ...task,
            id: opvolgerId,
            status: "te-doen",
            datum,
            voltooid: null,
            verwijderd: null,
            opvolgerId: null,
            subtakenMee: [],
            aangemaakt: nowIso,
            gewijzigd: nowIso,
            tijdstippen: {},
          });
          // The subtasks come along, open again (BR-TAAK-05).
          for (const child of children) {
            next.push({ ...child, id: derivedId(opvolgerId, child.id), ouderId: opvolgerId, status: "te-doen", voltooid: null, opvolgerId: null, subtakenMee: [], aangemaakt: nowIso, gewijzigd: nowIso, tijdstippen: {} });
          }
          task.opvolgerId = opvolgerId;
        }
      }
      touch(task);
    } else if (operation.type === "reopen") {
      const task = index.get(uuid(operation.id));
      if (!task || task.status !== "klaar") continue;
      const tijdstip = isoTime(operation.tijdstip);
      if (!newer(tijdstip, task.tijdstippen.status)) continue;
      task.status = "te-doen";
      task.voltooid = null;
      if (tijdstip) task.tijdstippen = { ...task.tijdstippen, status: tijdstip };
      for (const childId of task.subtakenMee) {
        const child = index.get(childId);
        if (child && child.status === "klaar") {
          child.status = "te-doen";
          child.voltooid = null;
          child.gewijzigd = nowIso;
        }
      }
      task.subtakenMee = [];
      // The next occurrence goes away again, unless it was changed in the meantime.
      const successor = task.opvolgerId ? index.get(task.opvolgerId) : null;
      if (successor && successor.status !== "klaar" && successor.gewijzigd === successor.aangemaakt) {
        next = next.filter((other) => other.id !== successor.id && other.ouderId !== successor.id);
      }
      task.opvolgerId = null;
      touch(task);
    } else if (operation.type === "delete") {
      const task = index.get(uuid(operation.id));
      if (!task || task.verwijderd) continue;
      task.verwijderd = nowIso;
      for (const child of next.filter((other) => other.ouderId === task.id && !other.verwijderd)) {
        child.verwijderd = nowIso;
        child.gewijzigd = nowIso;
      }
      touch(task);
    } else if (operation.type === "restore") {
      const task = index.get(uuid(operation.id));
      if (!task || !task.verwijderd) continue;
      const when = task.verwijderd;
      task.verwijderd = null;
      for (const child of next.filter((other) => other.ouderId === task.id && other.verwijderd === when)) {
        child.verwijderd = null;
        child.gewijzigd = nowIso;
      }
      touch(task);
    } else {
      throw badRequest("Onbekende wijziging.");
    }
  }

  if (changes === 0) return { tasks, message: null };
  // Deleted tasks are dropped for good after 30 days, while the file is written anyway.
  next = next.filter((task) => !task.verwijderd || daysAgo(task.verwijderd, nowIso) <= KEEP_DELETED_DAYS);
  return { tasks: next, message: `Taken bijgewerkt via Northstar (${changes} ${changes === 1 ? "wijziging" : "wijzigingen"})` };
}

/** Only what the browser needs: deleted tasks older than a day are left out. */
export function publicTasks(tasks, nowIso) {
  return tasks.filter((task) => !task.verwijderd || daysAgo(task.verwijderd, nowIso) <= 1);
}

export function takenConfigFromEnv(env) {
  const token = env.GITHUB_DATA_TOKEN?.trim();
  const repo = env.GITHUB_DATA_REPO?.trim();
  if (!token || !repo) return null;
  const path = env.GITHUB_DATA_TASKS_PATH?.trim() || "taken/taken.json";
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) || !/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*\.json$/.test(path)) {
    const error = new Error("De takenkoppeling is ongeldig ingesteld.");
    error.status = 500;
    error.kind = "config";
    error.code = "invalid_config";
    error.reason = "invalid-repo";
    throw error;
  }
  return { token, repo, path };
}

/**
 * github(method, body?) must return { status, json } for the configured file (Contents API);
 * blob(sha) returns { status, json } for a git blob (files over 1 MB).
 * onChange(value) is called with the new public value after every write.
 */
export function createTakenService({ github, blob, now = () => Date.now(), ttlMs = 60 * 1000, onChange = () => {} }) {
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
    // No file yet: the list starts empty and the first change creates it.
    if (status === 404) return { tasks: [], unreadable: [], sha: null };
    if (status !== 200 || typeof json?.sha !== "string") throw upstream(status);
    let content = typeof json.content === "string" ? json.content : "";
    // Files over 1 MB come without content from the Contents API; fetch the blob instead.
    if (!content && json.size > 0) {
      const large = await blob(json.sha);
      if (large.status !== 200 || typeof large.json?.content !== "string") throw upstream(large.status);
      content = large.json.content;
    }
    return { ...readTasks(Buffer.from(content, "base64").toString("utf8")), sha: json.sha };
  }

  function publish(tasks) {
    const nowIso = new Date(now()).toISOString();
    const value = { taken: publicTasks(tasks, nowIso), today: brusselsDate(now()), stale: false, updatedAt: nowIso };
    cache = { value, expiresAt: now() + ttlMs };
    return value;
  }

  async function get({ refresh = false } = {}) {
    if (!refresh && cache && cache.expiresAt > now() && cache.value.today === brusselsDate(now())) return cache.value;
    if (inFlight) return inFlight;
    inFlight = (async () => {
      const started = writes;
      try {
        const { tasks } = await readFile();
        // A write finished while this read was on its way: what was read may be older.
        return writes !== started ? cache.value : publish(tasks);
      } catch (error) {
        if (cache) return { ...cache.value, stale: true };
        throw error;
      } finally {
        inFlight = null;
      }
    })();
    return inFlight;
  }

  /** The newest value without a GitHub call when one is cached (for a new stream). */
  const current = () => cache?.value ?? null;

  // Writes one at a time, so the server never races itself for the same sha.
  let queue = Promise.resolve();
  function apply(operations) {
    const run = queue.then(async () => {
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        const file = await readFile();
        const nowIso = new Date(now()).toISOString();
        const result = applyTaskOperations(file.tasks, operations, nowIso, brusselsDate(now()));
        if (!result.message) return publish(file.tasks);
        const { status } = await github("PUT", {
          message: result.message,
          content: Buffer.from(serializeTasks(result.tasks, file.unreadable), "utf8").toString("base64"),
          ...(file.sha ? { sha: file.sha } : {}),
        });
        if (status === 200 || status === 201) {
          writes += 1;
          const value = publish(result.tasks);
          onChange(value);
          return value;
        }
        if (status !== 409 && status !== 422) throw upstream(status);
      }
      const error = new Error("De taken werden tegelijk gewijzigd; probeer opnieuw.");
      error.status = 409;
      throw error;
    });
    queue = run.catch(() => {});
    return run;
  }

  return { get, current, apply };
}

/**
 * Server-sent events for /api/taken/stream: every open tab gets the new list after a write, so
 * other devices show it within seconds without reloading (BR-TAAK-13). A heartbeat every 25 s
 * keeps proxies from closing the line; a stream ends after 30 minutes so the browser connects
 * again and the session is checked anew.
 */
export function createTaskStream({ maxClients = 20, heartbeatMs = 25000, maxAgeMs = 30 * 60 * 1000, setTimer = setInterval, clearTimer = clearInterval } = {}) {
  const clients = new Set();

  function send(response, value) {
    response.write(`event: taken\ndata: ${JSON.stringify(value)}\n\n`);
  }

  function open(response, initial) {
    if (clients.size >= maxClients) {
      // The oldest stream makes room (an old tab somewhere).
      const oldest = clients.values().next().value;
      oldest?.end();
    }
    response.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-store",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    const opened = Date.now();
    const client = {
      response,
      end: () => {
        clearTimer(client.timer);
        clients.delete(client);
        if (!response.writableEnded) response.end();
      },
    };
    client.timer = setTimer(() => {
      if (Date.now() - opened > maxAgeMs) client.end();
      else response.write(": hartslag\n\n");
    }, heartbeatMs);
    clients.add(client);
    response.on("close", client.end);
    response.write("retry: 5000\n\n");
    if (initial) send(response, initial);
    return client;
  }

  function broadcast(value) {
    for (const client of clients) {
      try {
        send(client.response, value);
      } catch {
        client.end();
      }
    }
  }

  return { open, broadcast, get size() { return clients.size; } };
}
