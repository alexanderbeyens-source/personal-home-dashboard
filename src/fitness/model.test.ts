import { describe, expect, it } from "vitest";
import {
  applyFitnessLocally,
  counters,
  exerciseChoices,
  formatSeconds,
  openSession,
  parseNumber,
  personalRecords,
  prefill,
  previousTime,
  progress,
  recordSetIds,
  validKg,
  validReps,
  weekStart,
  wouldBeRecord,
  type FitnessDoc,
  type Session,
} from "./model";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const CHEST = id(900);
const ROW = id(901);

function session(n: number, datum: string, sets: [string, number, number][], einde: string | null = `${datum}T19:00:00.000Z`): Session {
  return {
    id: id(n),
    datum,
    start: `${datum}T18:00:00.000Z`,
    einde,
    sets: sets.map(([oefeningId, kg, reps], index) => ({ id: id(n * 100 + index), oefeningId, kg, reps, tijd: `${datum}T18:${String(10 + index).padStart(2, "0")}:00.000Z`, tijdstip: null })),
  };
}

function doc(sessies: Session[]): FitnessDoc {
  return {
    oefeningen: [
      { id: CHEST, naam: "Chest press", groep: "Borst", verborgen: false, tijdstip: null },
      { id: ROW, naam: "Seated row", groep: "Rug", verborgen: false, tijdstip: null },
      { id: id(902), naam: "Oud toestel", groep: "Rug", verborgen: true, tijdstip: null },
    ],
    sessies,
    instellingen: { rustSeconden: 90, tijdstip: null },
  };
}

const history = doc([
  session(1, "2026-12-07", [[CHEST, 50, 10], [CHEST, 50, 8], [ROW, 40, 12]]),
  session(2, "2026-12-14", [[CHEST, 52.5, 10], [CHEST, 55, 6], [ROW, 40, 12]]),
]);

describe("records", () => {
  it("keeps the heaviest weight per exercise, with the most reps at that weight", () => {
    const records = personalRecords(history);
    expect(records.get(CHEST)).toMatchObject({ kg: 55, reps: 6, datum: "2026-12-14" });
    expect(records.get(ROW)).toMatchObject({ kg: 40, reps: 12, datum: "2026-12-07" });
  });

  it("marks the sets that beat every earlier set, but not the very first time", () => {
    const ids = recordSetIds(history);
    expect([...ids]).toEqual([id(200), id(201)]);
    expect(wouldBeRecord(history, CHEST, 57.5)).toBe(true);
    expect(wouldBeRecord(history, CHEST, 55)).toBe(false);
    expect(wouldBeRecord(history, id(902), 100)).toBe(false);
  });

  it("never counts body-weight sets as a record", () => {
    const body = doc([session(1, "2026-12-07", [[ROW, 0, 10], [ROW, 0, 15]])]);
    expect(personalRecords(body).size).toBe(0);
    expect(recordSetIds(body).size).toBe(0);
  });
});

describe("prefill and last time", () => {
  it("uses the last set in this session, else the last time you did the exercise", () => {
    const running = doc([...history.sessies, session(3, "2026-12-16", [[CHEST, 45, 12]], null)]);
    expect(prefill(running, CHEST, id(3))).toEqual({ kg: 45, reps: 12 });
    expect(prefill(running, ROW, id(3))).toEqual({ kg: 40, reps: 12 });
    expect(prefill(running, id(902), id(3))).toBeNull();
    expect(previousTime(running, CHEST, id(3))).toMatchObject({ datum: "2026-12-14" });
    expect(previousTime(running, CHEST, id(3))!.sets.map((set) => set.kg)).toEqual([52.5, 55]);
  });
});

describe("progress and counters", () => {
  it("gives the heaviest set per session, oldest first", () => {
    expect(progress(history, CHEST)).toEqual([
      { datum: "2026-12-07", sessieId: id(1), kg: 50, reps: 10, record: false },
      { datum: "2026-12-14", sessieId: id(2), kg: 55, reps: 6, record: true },
    ]);
  });

  it("counts sessions from Monday and from the first of the month", () => {
    expect(weekStart("2026-12-20")).toBe("2026-12-14"); // Sunday → Monday before
    expect(weekStart("2026-12-14")).toBe("2026-12-14");
    expect(counters(history, "2026-12-20")).toEqual({ week: 1, month: 2 });
    expect(counters(history, "2027-01-02")).toEqual({ week: 0, month: 0 });
  });

  it("lists visible exercises, the recently used ones first", () => {
    const { recent, byGroup } = exerciseChoices(history);
    expect(recent.map((exercise) => exercise.naam)).toEqual(["Seated row", "Chest press"]);
    expect(byGroup.map(([group]) => group)).toEqual(["Borst", "Rug"]);
    expect(byGroup[1][1].map((exercise) => exercise.naam)).toEqual(["Seated row"]);
  });
});

describe("local changes", () => {
  it("shows a started session, a new set, an edit and a delete before the server answers", () => {
    let [next] = applyFitnessLocally([history], [{ type: "sessie-start", sessie: { id: id(3), start: "2026-12-16T23:30:00.000Z" } }]);
    expect(openSession(next)).toMatchObject({ id: id(3), datum: "2026-12-17" });
    [next] = applyFitnessLocally([next], [
      { type: "set-add", sessieId: id(3), set: { id: id(301), oefeningId: CHEST, kg: 60, reps: 5, tijd: "2026-12-16T23:40:00.000Z" } },
      { type: "set-add", sessieId: id(3), set: { id: id(301), oefeningId: CHEST, kg: 60, reps: 5, tijd: "2026-12-16T23:40:00.000Z" } },
      { type: "set-update", sessieId: id(3), id: id(301), reps: 6, tijdstip: "2026-12-16T23:41:00.000Z" },
    ]);
    expect(openSession(next)!.sets).toHaveLength(1);
    expect(openSession(next)!.sets[0]).toMatchObject({ kg: 60, reps: 6 });
    [next] = applyFitnessLocally([next], [{ type: "set-delete", sessieId: id(3), id: id(301) }, { type: "sessie-end", id: id(3), einde: "2026-12-17T00:30:00.000Z" }]);
    expect(openSession(next)).toBeNull();
    expect(next.sessies.at(-1)!.sets).toEqual([]);
  });
});

describe("input", () => {
  it("reads Belgian and English decimals and checks what the server accepts", () => {
    expect(parseNumber("52,5")).toBe(52.5);
    expect(parseNumber(" 52.5 ")).toBe(52.5);
    expect(parseNumber("")).toBeNull();
    expect(parseNumber("5a")).toBeNull();
    expect(validKg(0)).toBe(true);
    expect(validKg(1001)).toBe(false);
    expect(validKg(12.345)).toBe(false);
    expect(validReps(0)).toBe(false);
    expect(validReps(8)).toBe(true);
    expect(formatSeconds(90)).toBe("1:30");
    expect(formatSeconds(4.2)).toBe("0:05");
  });
});
