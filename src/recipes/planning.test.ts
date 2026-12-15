import { describe, expect, it } from "vitest";
import { addDays, applyPlanLocally, copyWeekOperations, isoWeek, itemsOfDay, mondayOf, mondayOfWeekKey, newPlanItem, nextPlanPortions, weekDays, weekKey, weekLabel } from "./planning";

const RECIPE = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
let n = 0;
const nextId = () => `20000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;

describe("weken", () => {
  it("een week loopt van maandag tot zondag", () => {
    expect(mondayOf("2026-12-15")).toBe("2026-12-14"); // a Tuesday
    expect(mondayOf("2026-12-20")).toBe("2026-12-14"); // a Sunday
    expect(mondayOf("2026-12-14")).toBe("2026-12-14");
    expect(weekDays("2026-12-28")).toEqual(["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"]);
  });

  it("ISO-weeknummers, ook rond nieuwjaar", () => {
    expect(isoWeek("2026-12-14")).toEqual({ jaar: 2026, week: 51 });
    expect(isoWeek("2026-12-28")).toEqual({ jaar: 2026, week: 53 });
    expect(isoWeek("2027-01-04")).toEqual({ jaar: 2027, week: 1 });
    expect(weekKey("2026-12-21")).toBe("2026-W52");
    expect(mondayOfWeekKey("2026-W52")).toBe("2026-12-21");
    expect(mondayOfWeekKey("2027-W01")).toBe("2027-01-04");
    expect(mondayOfWeekKey("2027-W53")).toBeNull(); // 2027 has 52 weeks
    expect(mondayOfWeekKey("onzin")).toBeNull();
  });

  it("toont de week leesbaar", () => {
    expect(weekLabel("2026-12-14")).toMatch(/^Week 51 · 14–20 dec\.?$/);
    expect(weekLabel("2026-12-28")).toMatch(/^Week 53 · 28 dec\.?–3 jan\.?$/);
    expect(weekLabel("2026-12-14", "2026-12-14")).toMatch(/^Deze week · 14–20 dec\.?$/);
    expect(weekLabel("2026-12-21", "2026-12-14")).toMatch(/^Volgende week · 21–27 dec\.?$/);
    expect(weekLabel("2026-12-07", "2026-12-14")).toMatch(/^Vorige week · /);
    expect(weekLabel("2026-12-28", "2026-12-14")).toMatch(/^Week 53 · /);
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("weekplanning lokaal", () => {
  const lasagne = newPlanItem(nextId(), "2026-12-16", "diner", RECIPE, 2);

  it("toont een wijziging meteen, zoals de server ze toepast", () => {
    const added = applyPlanLocally([], [{ type: "add", item: lasagne }, { type: "add", item: lasagne }]);
    expect(added).toHaveLength(1);
    const moved = applyPlanLocally(added, [{ type: "update", id: lasagne.id, datum: "2026-12-19", moment: "lunch", tijdstip: "2026-12-15T10:00:00.000Z" }]);
    expect(moved[0]).toMatchObject({ datum: "2026-12-19", moment: "lunch", porties: 2 });
    expect(applyPlanLocally(moved, [{ type: "delete", id: lasagne.id }])).toEqual([]);
  });

  it("Scenario: kopieer naar volgende week, zonder wat er al staat te verdubbelen", () => {
    const soup = newPlanItem(nextId(), "2026-12-18", "lunch", OTHER, 1);
    const alreadyThere = newPlanItem(nextId(), "2026-12-23", "diner", RECIPE, 2);
    const outside = newPlanItem(nextId(), "2026-12-22", "diner", OTHER, 2);
    const items = [lasagne, soup, alreadyThere, outside];
    const operations = copyWeekOperations(items, "2026-12-14", nextId);
    expect(operations).toHaveLength(2);
    const result = applyPlanLocally(items, operations);
    expect(result.filter((item) => item.datum === "2026-12-23")).toHaveLength(1);
    expect(result.some((item) => item.datum === "2026-12-25" && item.receptId === OTHER && item.moment === "lunch")).toBe(true);
  });

  it("orden per moment en kies porties in halve stappen", () => {
    const breakfast = newPlanItem(nextId(), "2026-12-16", "ontbijt", OTHER, 1);
    expect(itemsOfDay([lasagne, breakfast], "2026-12-16").map((item) => item.moment)).toEqual(["ontbijt", "diner"]);
    expect(nextPlanPortions(1, -1)).toBe(0.5);
    expect(nextPlanPortions(0.5, -1)).toBe(0.5);
    expect(nextPlanPortions(0.5, 1)).toBe(1);
    expect(nextPlanPortions(2, 1)).toBe(3);
    expect(nextPlanPortions(20, 1)).toBe(20);
  });
});
