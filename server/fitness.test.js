import { describe, expect, it } from "vitest";
import {
  STARTER_EXERCISES,
  applyFitnessOperations,
  createFitnessService,
  fitnessConfigFromEnv,
  parseFitness,
  serializeFitness,
  validateSession,
} from "./fitness.js";

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const START = "2026-12-16T17:30:00.000Z"; // Wednesday 16 December, 18:30 in Brussels
const empty = () => parseFitness(serializeFitness({ oefeningen: STARTER_EXERCISES, sessies: [], instellingen: { rustSeconden: 90, tijdstip: null } }));
const chest = STARTER_EXERCISES[0].id;
const startOp = { type: "sessie-start", sessie: { id: id(1), start: START } };
const setOp = (n, kg = 50, reps = 10, tijd = `2026-12-16T17:${30 + n}:00.000Z`) => ({ type: "set-add", sessieId: id(1), set: { id: id(100 + n), oefeningId: chest, reps, kg, tijd } });

describe("fitness validation", () => {
  it("starts with a short list of starter exercises with fixed ids", () => {
    expect(STARTER_EXERCISES.length).toBeGreaterThan(5);
    expect(STARTER_EXERCISES[0]).toMatchObject({ naam: "Chest press", groep: "Borst", verborgen: false });
    expect(new Set(STARTER_EXERCISES.map((exercise) => exercise.id)).size).toBe(STARTER_EXERCISES.length);
    expect(parseFitness(serializeFitness(empty())).oefeningen).toHaveLength(STARTER_EXERCISES.length);
  });

  it("puts a session on its Belgian day", () => {
    expect(validateSession({ id: id(1), start: "2026-12-16T23:30:00.000Z" }).datum).toBe("2026-12-17");
  });

  it("refuses invalid sets and keeps the file readable after hand edits", () => {
    const { doc } = applyFitnessOperations(empty(), [startOp]);
    expect(() => applyFitnessOperations(doc, [setOp(1, -1)])).toThrow("Gewicht");
    expect(() => applyFitnessOperations(doc, [setOp(1, 50.123)])).toThrow("Gewicht");
    expect(() => applyFitnessOperations(doc, [setOp(1, 50, 0)])).toThrow("Reps");
    expect(() => applyFitnessOperations(doc, [setOp(1, 50, 2.5)])).toThrow("Reps");
    expect(() => applyFitnessOperations(doc, [{ type: "instellingen", rustSeconden: 5 }])).toThrow("Rusttijd");
    expect(() => applyFitnessOperations(doc, [{ type: "iets" }])).toThrow("Onbekende wijziging.");
    const text = JSON.stringify({ oefeningen: [STARTER_EXERCISES[0], { id: "kapot" }], sessies: [{ id: id(1), start: START, sets: [{ id: "x" }] }, { id: "y" }] });
    const parsed = parseFitness(text);
    expect(parsed.oefeningen).toHaveLength(1);
    expect(parsed.sessies).toHaveLength(1);
    expect(parsed.sessies[0].sets).toEqual([]);
    expect(parsed.instellingen.rustSeconden).toBe(90);
  });
});

describe("fitness operations", () => {
  it("starts a session once, logs sets and ends it, even when operations arrive twice", () => {
    let { doc, message } = applyFitnessOperations(empty(), [startOp, startOp, setOp(1, 50), setOp(1, 50), setOp(2, 52.5, 8)]);
    expect(message).toContain("3 wijzigingen");
    expect(doc.sessies).toHaveLength(1);
    expect(doc.sessies[0]).toMatchObject({ datum: "2026-12-16", start: START, einde: null });
    expect(doc.sessies[0].sets.map((set) => [set.kg, set.reps])).toEqual([[50, 10], [52.5, 8]]);
    ({ doc } = applyFitnessOperations(doc, [{ type: "sessie-end", id: id(1), einde: "2026-12-16T18:30:00.000Z" }]));
    expect(doc.sessies[0].einde).toBe("2026-12-16T18:30:00.000Z");
    // A second end changes nothing; reopen makes it open again.
    expect(applyFitnessOperations(doc, [{ type: "sessie-end", id: id(1), einde: "2026-12-16T19:00:00.000Z" }]).message).toBeNull();
    expect(applyFitnessOperations(doc, [{ type: "sessie-reopen", id: id(1) }]).doc.sessies[0].einde).toBeNull();
  });

  it("edits and deletes a set; the latest device time wins", () => {
    let { doc } = applyFitnessOperations(empty(), [startOp, setOp(1)]);
    ({ doc } = applyFitnessOperations(doc, [{ type: "set-update", sessieId: id(1), id: id(101), kg: 55, tijdstip: "2026-12-16T17:40:00.000Z" }]));
    expect(doc.sessies[0].sets[0].kg).toBe(55);
    const older = applyFitnessOperations(doc, [{ type: "set-update", sessieId: id(1), id: id(101), kg: 40, tijdstip: "2026-12-16T17:39:00.000Z" }]);
    expect(older.message).toBeNull();
    ({ doc } = applyFitnessOperations(doc, [{ type: "set-delete", sessieId: id(1), id: id(101) }]));
    expect(doc.sessies[0].sets).toEqual([]);
    expect(applyFitnessOperations(doc, [{ type: "set-delete", sessieId: id(1), id: id(101) }]).message).toBeNull();
  });

  it("drops a set for a session that was deleted meanwhile", () => {
    let { doc } = applyFitnessOperations(empty(), [startOp]);
    ({ doc } = applyFitnessOperations(doc, [{ type: "sessie-delete", id: id(1) }]));
    expect(applyFitnessOperations(doc, [setOp(1)]).message).toBeNull();
  });

  it("adds, renames and hides exercises, and changes the rest time", () => {
    let { doc } = applyFitnessOperations(empty(), [{ type: "oefening-add", oefening: { id: id(7), naam: "  Hip\nthrust ", groep: "Benen" } }]);
    expect(doc.oefeningen.at(-1)).toMatchObject({ id: id(7), naam: "Hip thrust", groep: "Benen", verborgen: false });
    ({ doc } = applyFitnessOperations(doc, [{ type: "oefening-update", id: chest, naam: "Chest press (Technogym)", verborgen: true, tijdstip: START }]));
    expect(doc.oefeningen[0]).toMatchObject({ naam: "Chest press (Technogym)", verborgen: true });
    ({ doc } = applyFitnessOperations(doc, [{ type: "instellingen", rustSeconden: 120, tijdstip: START }]));
    expect(doc.instellingen.rustSeconden).toBe(120);
    expect(() => applyFitnessOperations(doc, [{ type: "oefening-add", oefening: { id: id(8), naam: " " } }])).toThrow("Geef een naam");
  });

  it("writes one line per session", () => {
    const { doc } = applyFitnessOperations(empty(), [startOp, setOp(1)]);
    const text = serializeFitness(doc);
    expect(text.split("\n").filter((line) => line.includes(id(1)))).toHaveLength(1);
    expect(parseFitness(text)).toEqual(doc);
  });
});

describe("fitness config", () => {
  it("needs the data token and repo, and refuses a strange path", () => {
    expect(fitnessConfigFromEnv({})).toBeNull();
    expect(fitnessConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/data" })).toEqual({ token: "t", repo: "me/data", path: "fitness/fitness.json" });
    expect(() => fitnessConfigFromEnv({ GITHUB_DATA_TOKEN: "t", GITHUB_DATA_REPO: "me/data", GITHUB_DATA_FITNESS_PATH: "../x.json" })).toThrow("ongeldig");
  });
});

describe("fitness service", () => {
  const NOW = Date.parse("2026-12-16T18:00:00.000Z");

  function fakeGithub() {
    const state = { file: null, sha: 0, puts: [] };
    const github = async (method, body) => {
      if (method === "GET") {
        if (!state.file) return { status: 404, json: null };
        return { status: 200, json: { sha: `sha${state.sha}`, content: Buffer.from(state.file).toString("base64") } };
      }
      if (body.sha && body.sha !== `sha${state.sha}`) return { status: 409, json: null };
      state.file = Buffer.from(body.content, "base64").toString("utf8");
      state.sha += 1;
      state.puts.push(body.message);
      return { status: 200, json: {} };
    };
    return { state, github };
  }

  it("serves the starter list before the file exists and creates it on the first change", async () => {
    const { state, github } = fakeGithub();
    const service = createFitnessService({ github, blob: async () => ({ status: 404 }), now: () => NOW });
    const first = await service.get();
    expect(first.fitness.oefeningen).toHaveLength(STARTER_EXERCISES.length);
    expect(first.today).toBe("2026-12-16");
    expect(state.puts).toHaveLength(0);
    const saved = await service.apply([startOp, setOp(1)]);
    expect(saved.fitness.sessies[0].sets).toHaveLength(1);
    expect(state.puts).toEqual(["Fitness bijgewerkt via Northstar (2 wijzigingen)"]);
    // Nothing new: no commit.
    await service.apply([startOp]);
    expect(state.puts).toHaveLength(1);
  });

  it("keeps sets, sessions and exercises it cannot read when something else is saved", async () => {
    const badSet = { id: id(200), oefeningId: chest, reps: 8, kg: 12.345, tijd: START };
    let content = JSON.stringify({ versie: 1, oefeningen: [STARTER_EXERCISES[0], { id: "kapot" }], sessies: [{ id: id(1), start: START, einde: null, sets: [badSet] }, { id: "y" }] });
    const service = createFitnessService({
      github: async (method, body) => {
        if (method === "PUT") content = Buffer.from(body.content, "base64").toString("utf8");
        return { status: 200, json: { sha: "s", content: Buffer.from(content).toString("base64") } };
      },
      now: () => NOW,
    });
    const value = await service.apply([setOp(1)]);
    expect(value.fitness.sessies[0].sets).toHaveLength(1);
    const stored = JSON.parse(content);
    expect(stored.sessies[0].sets).toHaveLength(2);
    expect(stored.sessies[0].sets).toContainEqual(badSet);
    expect(stored.sessies).toContainEqual({ id: "y" });
    expect(stored.oefeningen).toContainEqual({ id: "kapot" });
  });

  it("reads a file over 1 MB as a blob", async () => {
    const text = serializeFitness(applyFitnessOperations(empty(), [startOp]).doc);
    const service = createFitnessService({
      github: async () => ({ status: 200, json: { sha: "a".repeat(40), content: "", size: 2_000_000 } }),
      blob: async () => ({ status: 200, json: { content: Buffer.from(text).toString("base64") } }),
      now: () => NOW,
    });
    expect((await service.get()).fitness.sessies).toHaveLength(1);
  });

  it("keeps the last answer when GitHub fails, marked stale", async () => {
    let fail = false;
    const service = createFitnessService({
      github: async () => (fail ? { status: 500, json: null } : { status: 404, json: null }),
      blob: async () => ({ status: 404 }),
      now: () => NOW,
      ttlMs: 0,
    });
    await service.get();
    fail = true;
    expect((await service.get()).stale).toBe(true);
  });
});
