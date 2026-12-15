import { describe, expect, it } from "vitest";
import { applyPlanOperations, validDate, validatePlanItem } from "./planning.js";

const NOW = "2026-12-15T10:00:00.000Z";
const TODAY = "2026-12-15";
const RECIPE = "00000000-0000-4000-8000-000000000001";
const OTHER = "00000000-0000-4000-8000-000000000002";
const itemId = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const item = (n, overrides = {}) => ({ id: itemId(n), datum: "2026-12-16", moment: "diner", receptId: RECIPE, porties: 2, ...overrides });
const apply = (items, operations) => applyPlanOperations(items, operations, NOW, TODAY);

describe("weekplanning: validatie", () => {
  it("bewaart datum, moment, recept, porties en versie", () => {
    expect(validatePlanItem(item(1))).toEqual({ id: itemId(1), datum: "2026-12-16", moment: "diner", receptId: RECIPE, porties: 2, versie: "origineel", gewijzigd: null, tijdstip: null, door: null });
    expect(validatePlanItem(item(1, { porties: 0.5 })).porties).toBe(0.5);
  });

  it("weigert een ongeldige datum, moment, porties of id", () => {
    expect(validDate("2026-02-30")).toBe(false);
    expect(() => validatePlanItem(item(1, { datum: "2026-02-30" }))).toThrow("Ongeldige datum.");
    expect(() => validatePlanItem(item(1, { moment: "brunch" }))).toThrow(/ontbijt, lunch, diner of snack/);
    expect(() => validatePlanItem(item(1, { porties: 0 }))).toThrow(/Porties/);
    expect(() => validatePlanItem(item(1, { porties: 21 }))).toThrow(/Porties/);
    expect(() => validatePlanItem(item(1, { porties: 1.25 }))).toThrow(/Porties/);
    expect(() => validatePlanItem(item(1, { receptId: "../x" }))).toThrow(/recept/);
  });
});

describe("weekplanning: bewerkingen", () => {
  it("Scenario: inplannen, en dezelfde bewerking twee keer telt één keer", () => {
    const first = apply([], [{ type: "add", item: item(1) }]);
    expect(first.items).toHaveLength(1);
    expect(first.items[0].gewijzigd).toBe(NOW);
    expect(first.message).toMatch(/1 wijziging/);
    expect(apply(first.items, [{ type: "add", item: item(1) }]).message).toBeNull();
  });

  it("Scenario: twee toestellen plannen tegelijk: beide blijven", () => {
    // Device B's batch is applied to the version that already holds device A's dish.
    const fromA = apply([], [{ type: "add", item: item(1) }]).items;
    const fromB = apply(fromA, [{ type: "add", item: item(2, { receptId: OTHER, moment: "lunch" }) }]).items;
    expect(fromB.map((entry) => entry.id)).toEqual([itemId(2), itemId(1)]);
  });

  it("verplaatst en wijzigt porties; de laatste wijziging wint", () => {
    const start = apply([], [{ type: "add", item: item(1) }]).items;
    const moved = apply(start, [{ type: "update", id: itemId(1), datum: "2026-12-19", moment: "lunch", porties: 3, tijdstip: "2026-12-15T10:01:00.000Z" }]).items;
    expect(moved[0]).toMatchObject({ datum: "2026-12-19", moment: "lunch", porties: 3 });
    // An older change that arrives late does not undo the newer one.
    const late = apply(moved, [{ type: "update", id: itemId(1), porties: 1, tijdstip: "2026-12-15T09:00:00.000Z" }]);
    expect(late.message).toBeNull();
    expect(() => apply(moved, [{ type: "update", id: itemId(1), moment: "brunch", tijdstip: NOW }])).toThrow();
    // A phone clock behind the server clock: the first change still counts.
    const behind = apply(start, [{ type: "update", id: itemId(1), porties: 4, tijdstip: "2026-12-15T08:00:00.000Z" }]);
    expect(behind.items[0].porties).toBe(4);
  });

  it("verwijderen wint: een wijziging aan een verwijderd item wordt genegeerd", () => {
    const start = apply([], [{ type: "add", item: item(1) }]).items;
    const deleted = apply(start, [{ type: "delete", id: itemId(1) }]);
    expect(deleted.items).toEqual([]);
    expect(apply(deleted.items, [{ type: "update", id: itemId(1), porties: 4, tijdstip: NOW }, { type: "delete", id: itemId(1) }]).message).toBeNull();
  });

  it("Scenario: een week kopiëren verdubbelt niet wat er al staat", () => {
    const start = apply([], [{ type: "add", item: item(1, { datum: "2026-12-23" }) }]).items;
    const copy = [
      { type: "add", item: item(2, { datum: "2026-12-23" }), overslaanAlsBestaat: true },
      { type: "add", item: item(3, { datum: "2026-12-24", receptId: OTHER }), overslaanAlsBestaat: true },
    ];
    const result = apply(start, copy);
    expect(result.items.map((entry) => entry.id)).toEqual([itemId(1), itemId(3)]);
    // Planning the same recipe twice on purpose (without the copy flag) is allowed.
    expect(apply(start, [{ type: "add", item: item(4, { datum: "2026-12-23" }) }]).items).toHaveLength(2);
  });

  it("ruimt items ouder dan 26 weken op bij het schrijven", () => {
    const old = { ...validatePlanItem(item(1, { datum: "2026-01-05" })), gewijzigd: NOW };
    expect(apply([old], [{ type: "add", item: item(2) }]).items.map((entry) => entry.id)).toEqual([itemId(2)]);
  });

  it("weigert een lege lijst, te veel bewerkingen en onbekende bewerkingen", () => {
    expect(() => apply([], [])).toThrow("Geen wijzigingen ontvangen.");
    expect(() => apply([], Array.from({ length: 51 }, (_, n) => ({ type: "delete", id: itemId(n) })))).toThrow(/Hoogstens 50/);
    expect(() => apply([], [{ type: "clear" }])).toThrow("Onbekende wijziging.");
  });
});
