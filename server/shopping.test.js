import { describe, expect, it } from "vitest";
import { applySettingsOperations, applyShoppingOperations, MAX_ITEMS, validateSetting, validateShoppingItem } from "./shopping.js";

const NOW = "2026-12-15T10:00:00.000Z";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const RECIPE = id(900);

const contribution = (sleutel, extra = {}) => ({ sleutel, soort: "planning", receptId: RECIPE, titel: "Soep", datum: "2026-12-21", moment: "diner", hoeveelheid: 200, eenheid: "g", tekst: "200 g ui", optioneel: false, omgerekend: false, ...extra });
const line = (n, extra = {}) => ({ id: id(n), key: "ui", naam: "ui", categorie: "groenten-fruit", categorieHerkomst: "geschat", afgevinkt: false, gewijzigd: null, tijdstip: null, door: null, bijdragen: [contribution(`p:${n}`)], ...extra });
const apply = (items, operations) => applyShoppingOperations(items, operations, NOW);

describe("shopping list validation", () => {
  it("accepts a line and cleans its text", () => {
    const item = validateShoppingItem(line(1, { naam: "  rode   ui " }));
    expect(item.naam).toBe("rode ui");
    expect(item.bijdragen[0]).toMatchObject({ hoeveelheid: 200, eenheid: "g", soort: "planning" });
  });

  it("refuses unknown categories, missing names and bad ids", () => {
    expect(() => validateShoppingItem(line(1, { categorie: "snoep" }))).toThrow("Onbekende winkelcategorie.");
    expect(() => validateShoppingItem(line(1, { naam: " " }))).toThrow("Naam ontbreekt.");
    expect(() => validateShoppingItem(line(1, { id: "x" }))).toThrow("Ongeldige lijn.");
    expect(() => validateShoppingItem(line(1, { bijdragen: [contribution("a", { hoeveelheid: -1 })] }))).toThrow("Ongeldige hoeveelheid.");
  });
});

describe("applyShoppingOperations", () => {
  it("adds a line once, even when the same operation arrives twice", () => {
    const op = { type: "add", item: line(1) };
    const first = apply([], [op]);
    expect(first.items).toHaveLength(1);
    expect(first.items[0].gewijzigd).toBe(NOW);
    expect(first.message).toBe("Boodschappenlijst bijgewerkt via Northstar (1 wijziging)");
    expect(apply(first.items, [op]).message).toBeNull();
  });

  it("joins the same ingredient into the unchecked line and never adds a recipe day twice", () => {
    const start = apply([], [{ type: "add", item: line(1) }]).items;
    const more = apply(start, [{ type: "add", item: line(2, { bijdragen: [contribution("p:2", { titel: "Curry", hoeveelheid: 150 })] }) }]).items;
    expect(more).toHaveLength(1);
    expect(more[0].bijdragen.map((entry) => entry.titel)).toEqual(["Soep", "Curry"]);
    // Making the list again for the same days: nothing changes.
    expect(apply(more, [{ type: "add", item: line(3, { bijdragen: [contribution("p:2")] }) }]).message).toBeNull();
  });

  it("starts a new line next to a checked one, so the cart stays right", () => {
    const checked = [validateShoppingItem(line(1, { afgevinkt: true }))];
    const result = apply(checked, [{ type: "add", item: line(2) }]).items;
    expect(result.map((item) => item.afgevinkt)).toEqual([true, false]);
  });

  it("remembers who checked a line, as set by the server (§17)", () => {
    const items = [validateShoppingItem(line(1, { door: "eigenaar" }))];
    expect(items[0].door).toBe("eigenaar");
    expect(apply(items, [{ type: "check", id: id(1), afgevinkt: true, door: "partner" }]).items[0].door).toBe("partner");
    expect(apply(items, [{ type: "check", id: id(1), afgevinkt: true }]).items[0].door).toBe("eigenaar");
  });

  it("keeps the latest tap per line, by device time", () => {
    const items = [validateShoppingItem(line(1))];
    const checked = apply(items, [{ type: "check", id: id(1), afgevinkt: true, tijdstip: "2026-12-15T10:00:05.000Z" }]).items;
    expect(checked[0].afgevinkt).toBe(true);
    // An older tap that arrives late changes nothing.
    expect(apply(checked, [{ type: "check", id: id(1), afgevinkt: false, tijdstip: "2026-12-15T10:00:01.000Z" }]).message).toBeNull();
    expect(apply(checked, [{ type: "check", id: id(1), afgevinkt: false, tijdstip: "2026-12-15T10:00:09.000Z" }]).items[0].afgevinkt).toBe(false);
  });

  it("keeps both changes when one device ticks off and the other adds", () => {
    const items = [validateShoppingItem(line(1, { key: "melk", naam: "melk" }))];
    const result = apply(items, [
      { type: "check", id: id(1), afgevinkt: true, tijdstip: "2026-12-15T10:00:00.000Z" },
      { type: "add", item: line(2, { key: "brood", naam: "brood", categorie: "brood" }) },
    ]);
    expect(result.items.map((item) => [item.naam, item.afgevinkt])).toEqual([["melk", true], ["brood", false]]);
    expect(result.message).toContain("2 wijzigingen");
  });

  it("clears only the lines that device saw, and a deleted line stays deleted", () => {
    const items = [1, 2, 3].map((n) => validateShoppingItem(line(n, { key: `k${n}`, naam: `n${n}` })));
    const cleared = apply(items, [{ type: "deleteMany", ids: [id(1), id(2)] }]).items;
    expect(cleared.map((item) => item.id)).toEqual([id(3)]);
    expect(apply(cleared, [{ type: "check", id: id(1), afgevinkt: true, tijdstip: null }]).message).toBeNull();
    expect(apply(cleared, [{ type: "delete", id: id(1) }]).message).toBeNull();
  });

  it("changes a category by hand and renames", () => {
    const items = [validateShoppingItem(line(1))];
    const result = apply(items, [{ type: "update", id: id(1), categorie: "zuivel-eieren", naam: "sjalot", tijdstip: "2026-12-15T10:00:00.000Z" }]).items;
    expect(result[0]).toMatchObject({ categorie: "zuivel-eieren", categorieHerkomst: "handmatig", naam: "sjalot" });
    expect(() => apply(items, [{ type: "update", id: id(1), categorie: "x" }])).toThrow("Onbekende winkelcategorie.");
  });

  it("refuses empty, too large and unknown batches, and a full list", () => {
    expect(() => apply([], [])).toThrow("Geen wijzigingen ontvangen.");
    expect(() => apply([], Array.from({ length: 51 }, () => ({ type: "delete", id: id(1) })))).toThrow("Hoogstens 50 wijzigingen tegelijk.");
    expect(() => apply([], [{ type: "x" }])).toThrow("Onbekende wijziging.");
    const full = Array.from({ length: MAX_ITEMS }, (_, n) => validateShoppingItem(line(n + 1, { key: `k${n}` })));
    expect(() => apply(full, [{ type: "add", item: line(5000, { key: "nieuw" }) }])).toThrow("De lijst is vol (300 lijnen).");
  });
});

describe("applySettingsOperations", () => {
  it("stores the pantry once, lower case and without doubles", () => {
    const result = applySettingsOperations([], [{ type: "setPantry", lijst: ["Zout", "peper", "zout"] }]);
    expect(result.entries).toEqual([{ id: "basisvoorraad", waarde: ["zout", "peper"] }]);
    expect(applySettingsOperations(result.entries, [{ type: "setPantry", lijst: ["zout", "peper"] }]).message).toBeNull();
  });

  it("remembers and forgets a shop category per ingredient", () => {
    const remembered = applySettingsOperations([], [{ type: "setCategory", key: "feta", categorie: "zuivel-eieren" }]).entries;
    expect(remembered).toEqual([{ id: "categorie:feta", waarde: "zuivel-eieren" }]);
    expect(applySettingsOperations(remembered, [{ type: "setCategory", key: "feta", categorie: null }]).entries).toEqual([]);
    expect(() => applySettingsOperations([], [{ type: "setCategory", key: "feta", categorie: "x" }])).toThrow("Onbekende winkelcategorie.");
  });

  it("drops unknown settings when reading the file", () => {
    expect(() => validateSetting({ id: "iets", waarde: 1 })).toThrow("Onbekende instelling.");
  });
});
