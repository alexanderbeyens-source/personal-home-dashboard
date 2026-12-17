import { describe, expect, it } from "vitest";
import { applyTakenLocally, completed, newTask, newsletterBlock, openOn, orderBetween, overdue, withoutDate, type Task } from "./model";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const task = (n: number, extra: Partial<Task> = {}) => newTask({ id: id(n), titel: `Taak ${n}`, volgorde: n, ...extra });
const today = "2026-12-17";

describe("local view of unsaved changes", () => {
  it("completes, with the open subtasks when asked, and reopens", () => {
    const tasks = [task(1), task(2, { ouderId: id(1) })];
    const done = applyTakenLocally(tasks, [{ type: "complete", id: id(1), subtaken: true, tijdstip: "2026-12-17T10:00:00.000Z" }]);
    expect(done.map((entry) => entry.status)).toEqual(["klaar", "klaar"]);
    const onlyParent = applyTakenLocally(tasks, [{ type: "complete", id: id(1), tijdstip: "2026-12-17T10:00:00.000Z" }]);
    expect(onlyParent.map((entry) => entry.status)).toEqual(["klaar", "te-doen"]);
    const reopened = applyTakenLocally([{ ...done[0], subtakenMee: [id(2)] }, done[1]], [{ type: "reopen", id: id(1), tijdstip: "2026-12-17T10:00:05.000Z" }]);
    expect(reopened.map((entry) => entry.status)).toEqual(["te-doen", "te-doen"]);
  });

  it("deletes with subtasks and restores them; clearing the date clears the time", () => {
    const tasks = [task(1, { datum: today, tijd: "09:00" }), task(2, { ouderId: id(1) })];
    const deleted = applyTakenLocally(tasks, [{ type: "delete", id: id(1) }]);
    expect(deleted.every((entry) => entry.verwijderd)).toBe(true);
    expect(applyTakenLocally(deleted, [{ type: "restore", id: id(1) }]).every((entry) => !entry.verwijderd)).toBe(true);
    const moved = applyTakenLocally(tasks, [{ type: "update", id: id(1), wijzigingen: { datum: null }, tijdstip: "x" }]);
    expect(moved[0]).toMatchObject({ datum: null, tijd: null });
  });
});

describe("lists", () => {
  const tasks = [
    task(1, { datum: today, tijd: "18:00" }),
    task(2, { datum: today, volgorde: 1 }),
    task(3, { datum: today, tijd: "08:30" }),
    task(4, { datum: "2026-12-15" }),
    task(5, { datum: "2026-12-10" }),
    task(6),
    task(7, { ouderId: id(6) }),
    task(8, { datum: "2026-12-19" }),
    task(9, { status: "klaar", voltooid: "2026-12-16T10:00:00.000Z", titel: "Facturen", beschrijving: "BTW" }),
    task(10, { status: "klaar", voltooid: "2026-12-17T10:00:00.000Z" }),
    task(11, { datum: today, verwijderd: "2026-12-17T10:00:00.000Z" }),
  ];

  it("orders a day: with a time first by time, then your own order (BR-TAAK-17)", () => {
    expect(openOn(tasks, today).map((entry) => entry.id)).toEqual([id(3), id(1), id(2)]);
  });

  it("shows overdue oldest first, and top-level tasks without a date", () => {
    expect(overdue(tasks, today).map((entry) => entry.id)).toEqual([id(5), id(4)]);
    expect(withoutDate(tasks).map((entry) => entry.id)).toEqual([id(6)]);
  });

  it("searches completed tasks in title and notes, newest first", () => {
    expect(completed(tasks).map((entry) => entry.id)).toEqual([id(10), id(9)]);
    expect(completed(tasks, "btw").map((entry) => entry.id)).toEqual([id(9)]);
  });

  it("builds the newsletter block: overdue, today and the next 3 days (BR-TAAK-19)", () => {
    const block = newsletterBlock(tasks, today);
    expect(block.overdue).toHaveLength(2);
    expect(block.today).toHaveLength(3);
    expect(block.days.map((entry) => [entry.day, entry.tasks.length])).toEqual([["2026-12-18", 0], ["2026-12-19", 1], ["2026-12-20", 0]]);
  });

  it("places a dragged task between its neighbours", () => {
    expect(orderBetween(task(1, { volgorde: 10 }), task(2, { volgorde: 20 }))).toBe(15);
    expect(orderBetween(undefined, task(2, { volgorde: 20 }))).toBe(-980);
  });
});
