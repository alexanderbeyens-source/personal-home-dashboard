import { describe, expect, it, vi } from "vitest";
import { applyTaskOperations, createTakenService, createTaskStream, derivedId, parseTasks, serializeTasks, takenConfigFromEnv, validateTask } from "./taken.js";

const NOW = "2026-12-16T09:00:00.000Z"; // Wednesday 16 December, 10:00 in Brussels
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const task = (n, extra = {}) => validateTask({ id: id(n), titel: `Taak ${n}`, aangemaakt: "2026-12-01T08:00:00.000Z", gewijzigd: "2026-12-01T08:00:00.000Z", ...extra });
const apply = (tasks, operations, now = NOW) => applyTaskOperations(tasks, operations, now);

describe("task validation", () => {
  it("cleans a new task and drops unknown fields", () => {
    const clean = validateTask({ id: id(1).toUpperCase(), titel: "  Bel\nmama ", labels: ["@Telefoon", "telefoon"], tijd: "18:00", geheim: "x" });
    expect(clean).toMatchObject({ id: id(1), titel: "Bel mama", labels: ["telefoon"], tijd: null, status: "te-doen" });
    expect(clean).not.toHaveProperty("geheim");
  });

  it("refuses invalid input", () => {
    expect(() => validateTask({ id: "x", titel: "a" })).toThrow("Ongeldige taak.");
    expect(() => validateTask({ id: id(1), titel: " " })).toThrow("Geef een titel.");
    expect(() => validateTask({ id: id(1), titel: "a", datum: "2026-02-30" })).toThrow("Ongeldige datum.");
    expect(() => validateTask({ id: id(1), titel: "a", datum: "2026-12-01", tijd: "25:00" })).toThrow("Ongeldig tijdstip.");
    expect(() => validateTask({ id: id(1), titel: "a", labels: ["met spatie"] })).toThrow("Een label bestaat");
    expect(() => validateTask({ id: id(1), titel: "a", herhaling: { tekst: "elk uur", regel: { freq: "uur" } } })).toThrow("Ongeldige herhaling.");
  });

  it("skips a hand-edited line that does not fit instead of failing", () => {
    const text = JSON.stringify({ versie: 1, taken: [task(1), { id: "kapot" }] });
    expect(parseTasks(text)).toHaveLength(1);
    expect(parseTasks(serializeTasks([task(2)]))[0].id).toBe(id(2));
  });
});

describe("task operations", () => {
  it("adds a task once, even when the operation arrives twice", () => {
    const add = { type: "add", taak: { id: id(1), titel: "Bel mama", datum: "2026-12-17", tijd: "18:00", labels: ["telefoon"] } };
    const { tasks, message } = apply([], [add, add]);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ titel: "Bel mama", datum: "2026-12-17", tijd: "18:00", aangemaakt: NOW });
    expect(message).toContain("1 wijziging");
    expect(apply(tasks, [add]).message).toBeNull();
  });

  it("accepts the order a browser gives a new task (Date.now())", () => {
    const add = { type: "add", taak: { id: id(1), titel: "Nieuw", volgorde: Date.parse("2026-12-17T14:00:00.000Z") } };
    expect(apply([], [add]).tasks[0].volgorde).toBe(Date.parse("2026-12-17T14:00:00.000Z"));
    const moved = { type: "update", id: id(1), wijzigingen: { volgorde: Date.parse("2030-01-01T00:00:00.000Z") + 0.5 }, tijdstip: NOW };
    expect(apply(apply([], [add]).tasks, [moved]).message).not.toBeNull();
    expect(() => apply([], [{ type: "add", taak: { id: id(2), titel: "x", volgorde: 1e16 } }])).toThrow("Ongeldige volgorde.");
  });

  it("keeps subtasks one level deep (BR-TAAK-02)", () => {
    const tasks = [task(1), task(2, { ouderId: id(1) })];
    expect(() => apply(tasks, [{ type: "add", taak: { id: id(3), titel: "x", ouderId: id(2) } }])).toThrow("Een subtaak kan zelf geen subtaken hebben.");
    expect(() => apply([...tasks, task(3)], [{ type: "update", id: id(1), wijzigingen: { ouderId: id(3) } }])).toThrow("Een taak met subtaken kan geen subtaak worden.");
    // A parent deleted on another device: the subtask is dropped quietly.
    const deleted = [task(4, { verwijderd: NOW })];
    expect(apply(deleted, [{ type: "add", taak: { id: id(5), titel: "x", ouderId: id(4) } }]).message).toBeNull();
  });

  it("lets the latest device time win per field (BR-TAAK-13)", () => {
    const tasks = [task(1)];
    let result = apply(tasks, [{ type: "update", id: id(1), wijzigingen: { titel: "Laptop", datum: "2026-12-20" }, tijdstip: "2026-12-16T08:59:00.000Z" }]);
    // An older change of the title from another device does not count; its date change does (new field).
    result = apply(result.tasks, [{ type: "update", id: id(1), wijzigingen: { titel: "Oud", labels: ["werk"] }, tijdstip: "2026-12-16T08:58:00.000Z" }]);
    expect(result.tasks[0]).toMatchObject({ titel: "Laptop", datum: "2026-12-20", labels: ["werk"] });
    // Clearing the date clears the time.
    result = apply([task(2, { datum: "2026-12-20", tijd: "09:00" })], [{ type: "update", id: id(2), wijzigingen: { datum: null }, tijdstip: NOW }]);
    expect(result.tasks[0]).toMatchObject({ datum: null, tijd: null });
    expect(() => apply(tasks, [{ type: "update", id: id(1), wijzigingen: { status: "klaar" } }])).toThrow("Vink een taak af");
  });

  it("completes a task and its open subtasks when asked, and undoes it (BR-TAAK-01, BR-TAAK-03)", () => {
    const tasks = [task(1), task(2, { ouderId: id(1) }), task(3, { ouderId: id(1), status: "klaar", voltooid: "2026-12-10T08:00:00.000Z" })];
    const done = apply(tasks, [{ type: "complete", id: id(1), subtaken: true, tijdstip: NOW }]).tasks;
    expect(done.map((entry) => entry.status)).toEqual(["klaar", "klaar", "klaar"]);
    expect(done[0]).toMatchObject({ voltooid: NOW, subtakenMee: [id(2)] });
    const reopened = apply(done, [{ type: "reopen", id: id(1), tijdstip: "2026-12-16T09:00:05.000Z" }], "2026-12-16T09:00:05.000Z").tasks;
    expect(reopened.map((entry) => entry.status)).toEqual(["te-doen", "te-doen", "klaar"]);
    expect(reopened[0].voltooid).toBeNull();
  });

  it("creates the next occurrence with fresh subtasks, and removes it again on undo (BR-TAAK-05, BR-TAAK-06)", () => {
    const repeat = { tekst: "elke maandag", regel: { freq: "week", interval: 1, dagen: [1], basis: "datum" } };
    const tasks = [task(1, { titel: "Vuilnis buiten", datum: "2026-12-07", tijd: "20:00", herhaling: repeat, labels: ["thuis"] }), task(2, { ouderId: id(1), status: "klaar", voltooid: NOW })];
    const operation = { type: "complete", id: id(1), opvolgerId: id(9), tijdstip: NOW };
    const done = apply(tasks, [operation, operation]).tasks;
    expect(done).toHaveLength(4);
    const next = done.find((entry) => entry.id === id(9));
    expect(next).toMatchObject({ titel: "Vuilnis buiten", datum: "2026-12-21", tijd: "20:00", status: "te-doen", labels: ["thuis"], herhaling: repeat });
    expect(done.find((entry) => entry.ouderId === id(9))).toMatchObject({ id: derivedId(id(9), id(2)), status: "te-doen" });
    expect(done[0]).toMatchObject({ status: "klaar", opvolgerId: id(9) });
    const undone = apply(done, [{ type: "reopen", id: id(1), tijdstip: "2026-12-16T09:00:03.000Z" }], "2026-12-16T09:00:03.000Z").tasks;
    expect(undone.map((entry) => entry.id)).toEqual([id(1), id(2)]);
  });

  it("keeps a changed next occurrence when the old one is reopened", () => {
    const repeat = { tekst: "elke dag", regel: { freq: "dag", interval: 1, basis: "datum" } };
    const done = apply([task(1, { datum: "2026-12-16", herhaling: repeat })], [{ type: "complete", id: id(1), opvolgerId: id(9) }]).tasks;
    const edited = apply(done, [{ type: "update", id: id(9), wijzigingen: { titel: "Anders" } }], "2026-12-16T09:01:00.000Z").tasks;
    const reopened = apply(edited, [{ type: "reopen", id: id(1) }], "2026-12-16T09:02:00.000Z").tasks;
    expect(reopened.map((entry) => entry.id)).toEqual([id(1), id(9)]);
  });

  it("deletes with its subtasks, restores them, and drops them for good after 30 days (BR-TAAK-16)", () => {
    const tasks = [task(1), task(2, { ouderId: id(1) })];
    const deleted = apply(tasks, [{ type: "delete", id: id(1) }]).tasks;
    expect(deleted.every((entry) => entry.verwijderd === NOW)).toBe(true);
    const restored = apply(deleted, [{ type: "restore", id: id(1) }]).tasks;
    expect(restored.every((entry) => entry.verwijderd === null)).toBe(true);
    const later = apply([...deleted, task(3)], [{ type: "delete", id: id(3) }], "2027-01-20T09:00:00.000Z").tasks;
    expect(later.map((entry) => entry.id)).toEqual([id(3)]);
  });

  it("refuses unknown or too many operations", () => {
    expect(() => apply([], [])).toThrow("Geen wijzigingen ontvangen.");
    expect(() => apply([], [{ type: "wis-alles" }])).toThrow("Onbekende wijziging.");
    expect(() => apply([], Array.from({ length: 51 }, () => ({ type: "delete", id: id(1) })))).toThrow("Hoogstens 50");
  });
});

describe("task configuration and storage", () => {
  it("reads the data repository settings", () => {
    expect(takenConfigFromEnv({})).toBeNull();
    expect(takenConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/northstar-data" })).toEqual({ token: "t", repo: "me/northstar-data", path: "taken/taken.json" });
    expect(() => takenConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/data", GITHUB_DATA_TASKS_PATH: "../x.json" })).toThrow("ongeldig ingesteld");
  });

  function fakeGithub() {
    const state = { content: null, sha: null, puts: 0 };
    const github = async (method, body) => {
      if (method === "GET") {
        if (!state.content) return { status: 404, json: null };
        return { status: 200, json: { sha: state.sha, content: Buffer.from(state.content).toString("base64") } };
      }
      if (body.sha !== (state.sha ?? undefined)) return { status: 409, json: null };
      state.puts += 1;
      state.content = Buffer.from(body.content, "base64").toString("utf8");
      state.sha = `sha${state.puts}`;
      return { status: state.puts === 1 ? 201 : 200, json: {} };
    };
    return { state, github };
  }

  it("starts empty, creates the file on the first change and tells the other devices", async () => {
    const { state, github } = fakeGithub();
    const changes = [];
    const service = createTakenService({ github, now: () => Date.parse(NOW), onChange: (value) => changes.push(value) });
    expect((await service.get()).taken).toEqual([]);
    const value = await service.apply([{ type: "add", taak: { id: id(1), titel: "Bel mama" } }]);
    expect(value.taken).toHaveLength(1);
    expect(value.today).toBe("2026-12-16");
    expect(JSON.parse(state.content).taken[0].titel).toBe("Bel mama");
    expect(changes).toHaveLength(1);
    // Nothing changed: no commit and no broadcast.
    await service.apply([{ type: "add", taak: { id: id(1), titel: "Bel mama" } }]);
    expect(state.puts).toBe(1);
    expect(changes).toHaveLength(1);
    expect(service.current()?.taken).toEqual(value.taken);
  });

  it("keeps a line it cannot read when something else is saved", async () => {
    const { state, github } = fakeGithub();
    const broken = { id: id(9), titel: "Met een label dat niet past", labels: ["Té gek"] };
    state.content = JSON.stringify({ versie: 1, taken: [broken] });
    state.sha = "sha0";
    const service = createTakenService({ github, now: () => Date.parse(NOW) });
    const value = await service.apply([{ type: "add", taak: { id: id(1), titel: "Bel mama" } }]);
    expect(value.taken.map((entry) => entry.id)).toEqual([id(1)]);
    expect(JSON.parse(state.content).taken).toContainEqual(broken);
  });

  it("does not let a slow read replace a newer list", async () => {
    const { github } = fakeGithub();
    let release;
    let slow = true;
    const service = createTakenService({
      now: () => Date.parse(NOW),
      github: async (method, body) => {
        const answer = await github(method, body);
        if (method === "GET" && slow) {
          slow = false;
          await new Promise((resolve) => { release = resolve; });
        }
        return answer;
      },
    });
    const reading = service.get();
    await vi.waitFor(() => expect(release).toBeTypeOf("function"));
    await service.apply([{ type: "add", taak: { id: id(1), titel: "Bel mama" } }]);
    release();
    expect((await reading).taken).toHaveLength(1);
    expect((await service.get()).taken).toHaveLength(1);
  });

  it("reads a file over 1 MB as a blob", async () => {
    const service = createTakenService({
      github: async () => ({ status: 200, json: { sha: "a".repeat(40), content: "", size: 2_000_000 } }),
      blob: async () => ({ status: 200, json: { content: Buffer.from(serializeTasks([task(1)])).toString("base64") } }),
      now: () => Date.parse(NOW),
    });
    expect((await service.get()).taken).toHaveLength(1);
  });

  it("writes one batch at a time so parallel requests do not race", async () => {
    const { state, github } = fakeGithub();
    const service = createTakenService({ github, now: () => Date.parse(NOW) });
    await Promise.all([1, 2, 3].map((n) => service.apply([{ type: "add", taak: { id: id(n), titel: `Taak ${n}` } }])));
    expect(JSON.parse(state.content).taken).toHaveLength(3);
  });
});

describe("task stream", () => {
  function fakeResponse() {
    const listeners = {};
    return {
      written: [],
      writableEnded: false,
      writeHead(status, headers) {
        this.status = status;
        this.headers = headers;
      },
      write(chunk) {
        this.written.push(chunk);
      },
      end() {
        this.writableEnded = true;
      },
      on(event, listener) {
        listeners[event] = listener;
      },
      emit(event) {
        listeners[event]?.();
      },
    };
  }

  it("sends the current list, then every change, and forgets closed streams", () => {
    const timers = [];
    const stream = createTaskStream({ setTimer: (fn) => timers.push(fn), clearTimer: () => {} });
    const response = fakeResponse();
    stream.open(response, { taken: [], today: "2026-12-16" });
    expect(response.headers["content-type"]).toContain("text/event-stream");
    expect(response.written.join("")).toContain('event: taken\ndata: {"taken":[],"today":"2026-12-16"}');
    stream.broadcast({ taken: [{ id: id(1) }] });
    expect(response.written.at(-1)).toContain(id(1));
    timers[0]();
    expect(response.written.at(-1)).toBe(": hartslag\n\n");
    response.emit("close");
    expect(stream.size).toBe(0);
  });

  it("closes the oldest stream when too many are open", () => {
    const stream = createTaskStream({ maxClients: 1, setTimer: () => 0, clearTimer: () => {} });
    const first = fakeResponse();
    stream.open(first, null);
    stream.open(fakeResponse(), null);
    expect(first.writableEnded).toBe(true);
    expect(stream.size).toBe(1);
  });
});
