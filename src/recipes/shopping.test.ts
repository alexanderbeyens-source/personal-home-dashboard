import { describe, expect, it } from "vitest";
import type { LibraryEntry, Recipe } from "../types";
import { parseIngredients } from "./units";
import {
  addOperations,
  applySettingsLocally,
  applyShoppingLocally,
  contributionsFor,
  groupedList,
  guessCategory,
  looseItem,
  pantryOf,
  quantityOf,
  rememberedCategories,
  shareText,
  lineName,
  shortSourcesOf,
  sourcesOf,
  splitPantry,
  type Contribution,
  type ShopCategory,
  type ShoppingItem,
} from "./shopping";

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const recipe = (titel: string, ingredients: string, porties = 2): Recipe => ({
  id: uuid(),
  titel: { waarde: titel, herkomst: "handmatig" },
  bron: { type: "eigen", url: null, auteur: null, geimporteerdOp: null },
  foto: null,
  porties: { waarde: porties, herkomst: "handmatig" },
  tijden: { voorbereiding: null, totaal: null },
  ingredienten: parseIngredients(ingredients, () => `i${++n}`, "handmatig"),
  stappen: [],
  macros: { perPortie: null, per100g: null, dekking: null },
  tags: [],
  verwijderdeAutoTags: [],
  notities: null,
  gegeten: true,
  gemaakt: { laatst: null, aantal: 0 },
  score: null,
  favoriet: false,
  aangemaakt: null,
  gewijzigd: null,
  varianten: [],
});

const noLibrary = new Map<string, LibraryEntry>();
const categoryOf = (key: string) => guessCategory(key, noLibrary, new Map());
const planned = (r: Recipe, datum: string, porties = 2) => ({ recipe: r, porties, soort: "planning" as const, datum, moment: "diner" as const });
const contribution = (hoeveelheid: number | null, eenheid: string | null, extra: Partial<Contribution> = {}): Contribution => ({
  sleutel: `s${++n}`, soort: "planning", receptId: null, titel: "Soep", datum: "2026-12-21", moment: "diner", hoeveelheid, eenheid, tekst: "", optioneel: false, omgerekend: false, ...extra,
});

/** Applies the add operations the way the server does and returns the lines. */
function listFrom(items: ShoppingItem[], entries: ReturnType<typeof contributionsFor>) {
  return applyShoppingLocally(items, addOperations(items, entries, uuid, categoryOf).operations);
}

describe("contributions from the week", () => {
  it("merges ui and ajuin from two recipes into one line with both sources", () => {
    const soep = recipe("Soep", "200 g ui");
    const curry = recipe("Curry", "150 g ajuin");
    const list = listFrom([], contributionsFor([planned(soep, "2026-12-21"), planned(curry, "2026-12-23")]));
    expect(list).toHaveLength(1);
    expect(list[0].naam).toBe("ui");
    expect(quantityOf(list[0].bijdragen).tekst).toBe("350 g");
    expect(sourcesOf(list[0].bijdragen)).toBe("Soep (ma) · Curry (wo)");
    expect(shortSourcesOf(list[0].bijdragen)).toBe("2 recepten · ma–wo");
    expect(shortSourcesOf(listFrom([], contributionsFor([planned(soep, "2026-12-21")]))[0].bijdragen)).toBe("Soep (ma)");
  });

  it("scales to the planned portions without calling that a conversion", () => {
    const lasagne = recipe("Lasagne", "500 g gehakt", 4);
    const [entry] = contributionsFor([planned(lasagne, "2026-12-21", 2)]);
    expect(entry.bijdrage).toMatchObject({ hoeveelheid: 250, eenheid: "g", omgerekend: false });
    expect(quantityOf([entry.bijdrage])).toMatchObject({ tekst: "250 g", omgerekend: false });
    const pannenkoek = recipe("Pannenkoek", "1 cup melk", 4);
    const [converted] = contributionsFor([planned(pannenkoek, "2026-12-21", 4)]);
    expect(converted.bijdrage).toMatchObject({ eenheid: "ml", omgerekend: true });
  });

  it("adds nothing twice when the list is made again for the same days", () => {
    const soep = recipe("Soep", "200 g ui\n1 wortel");
    const entries = contributionsFor([planned(soep, "2026-12-21")]);
    const list = listFrom([], entries);
    expect(addOperations(list, entries, uuid, categoryOf)).toMatchObject({ operations: [], newLines: 0, ingredients: 0 });
    // The same recipe on another day does count.
    const again = addOperations(list, contributionsFor([planned(soep, "2026-12-22")]), uuid, categoryOf);
    expect(again).toMatchObject({ ingredients: 2, newLines: 0 });
  });

  it("keeps the pantry apart and adds it on request", () => {
    const soep = recipe("Soep", "1 snufje zout\n200 g ui");
    const { toAdd, inPantry } = splitPantry(contributionsFor([planned(soep, "2026-12-21")]), ["Zout", "peper"]);
    expect(toAdd.map((entry) => entry.key)).toEqual(["ui"]);
    expect(inPantry.map((entry) => entry.key)).toEqual(["zout"]);
  });

  it("starts a new line next to a checked one", () => {
    const soep = recipe("Soep", "200 g ui");
    const first = listFrom([], contributionsFor([planned(soep, "2026-12-21")])).map((item) => ({ ...item, afgevinkt: true }));
    const result = addOperations(first, contributionsFor([planned(soep, "2026-12-22")]), uuid, categoryOf);
    expect(result.newLines).toBe(1);
    expect(applyShoppingLocally(first, result.operations).map((item) => item.afgevinkt)).toEqual([true, false]);
  });

  it("only adds the chosen ingredients ('Ontbrekende op lijst')", () => {
    const r = recipe("Pasta", "200 g spaghetti\n1 courgette");
    const ids = new Set([r.ingredienten[1].id]);
    expect(contributionsFor([{ recipe: r, porties: 2, soort: "maken", datum: "2026-12-15", moment: null, ingredientIds: ids }]).map((entry) => entry.key)).toEqual(["courgette"]);
  });
});

describe("quantityOf", () => {
  it("adds weights, volumes and spoons, and keeps groups apart", () => {
    expect(quantityOf([contribution(2, "stuk"), contribution(100, "g")]).tekst).toBe("2 stuks + 100 g");
    expect(quantityOf([contribution(2, "el"), contribution(100, "ml")])).toMatchObject({ tekst: "130 ml", omgerekend: true });
    expect(quantityOf([contribution(1, "el"), contribution(1, "el")])).toMatchObject({ tekst: "2 el", omgerekend: false });
    expect(quantityOf([contribution(1, "blik"), contribution(400, "g"), contribution(2, null)]).tekst).toBe("1 blik + 2 stuks + 400 g");
    expect(quantityOf([contribution(0.8, "kg"), contribution(400, "g")]).tekst).toBe("1,2 kg");
  });

  it("shows amounts without a number and optional lines", () => {
    expect(quantityOf([contribution(null, null), contribution(1, "bos")]).tekst).toBe("1 bos + zonder hoeveelheid");
    expect(quantityOf([contribution(null, null)]).tekst).toBe("");
    expect(quantityOf([contribution(1, null, { optioneel: true })])).toMatchObject({ tekst: "1 stuk", optioneel: true });
  });
});

describe("categories", () => {
  it("uses your correction, then NEVO, then a word list, else 'overige'", () => {
    const library = new Map<string, LibraryEntry>([["feta", { groep: "Kaas" } as LibraryEntry]]);
    expect(guessCategory("feta", library, new Map())).toEqual({ categorie: "zuivel-eieren", herkomst: "geschat" });
    expect(guessCategory("feta", library, new Map<string, ShopCategory>([["feta", "overige"]]))).toEqual({ categorie: "overige", herkomst: "handmatig" });
    expect(guessCategory("champignon", noLibrary, new Map()).categorie).toBe("groenten-fruit");
    expect(guessCategory("bloemkool", noLibrary, new Map()).categorie).toBe("groenten-fruit");
    expect(guessCategory("kipfilet", noLibrary, new Map()).categorie).toBe("vlees-vis");
    expect(guessCategory("tomaten uit blik", noLibrary, new Map()).categorie).toBe("conserven");
    expect(guessCategory("wc-papier", noLibrary, new Map())).toEqual({ categorie: "huishouden", herkomst: "geschat" });
    expect(guessCategory("verjaardagskaart", noLibrary, new Map())).toEqual({ categorie: "overige", herkomst: "geschat" });
  });

  it("reads the shared settings", () => {
    const entries = applySettingsLocally([], [{ type: "setPantry", lijst: ["Zout", "zout", "peper"] }, { type: "setCategory", key: "feta", categorie: "zuivel-eieren" }]);
    expect(pantryOf(entries)).toEqual(["zout", "peper"]);
    expect(rememberedCategories(entries).get("feta")).toBe("zuivel-eieren");
    expect(pantryOf([])).toBeNull();
  });
});

describe("loose items, the local view and sharing", () => {
  it("keeps a typed line as typed, in a guessed category", () => {
    const item = looseItem("  2 rollen  wc-papier ", uuid(), categoryOf)!;
    expect(item).toMatchObject({ naam: "2 rollen wc-papier", key: null, categorie: "huishouden", categorieHerkomst: "geschat" });
    expect(looseItem("1 liter melk", uuid(), categoryOf)!.categorie).toBe("zuivel-eieren");
    expect(looseItem("   ", uuid(), categoryOf)).toBeNull();
  });

  it("applies taps, category changes and clearing like the server", () => {
    const melk = looseItem("melk", uuid(), categoryOf)!;
    const brood = looseItem("brood", uuid(), categoryOf)!;
    let list = applyShoppingLocally([], [{ type: "add", item: melk }, { type: "add", item: brood }]);
    list = applyShoppingLocally(list, [{ type: "check", id: melk.id, afgevinkt: true, tijdstip: "2026-12-15T10:00:00.000Z" }]);
    expect(groupedList(list)).toMatchObject({ open: 1, inCart: [{ naam: "melk" }] });
    list = applyShoppingLocally(list, [{ type: "update", id: brood.id, categorie: "diepvries", tijdstip: "2026-12-15T10:00:01.000Z" }]);
    expect(list[1]).toMatchObject({ categorie: "diepvries", categorieHerkomst: "handmatig" });
    expect(applyShoppingLocally(list, [{ type: "deleteMany", ids: [melk.id] }]).map((item) => item.naam)).toEqual(["brood"]);
  });

  it("shares plain text per category, without what is in the cart", () => {
    const soep = recipe("Soep", "200 g ui\n1 kipfilet");
    const list = listFrom([], contributionsFor([planned(soep, "2026-12-21")]));
    const checked = list.map((item) => (item.naam === "kipfilet" ? { ...item, afgevinkt: true } : item));
    expect(shareText(checked)).toBe("Boodschappen\n\nGroenten & fruit\n- ui 200 g");
  });

  it("toont het woord van het recept als alleen een synoniem het op de sleutel zet", () => {
    expect(lineName("look", "knoflook")).toBe("knoflook");
    expect(lineName("look", "2 teentjes knoflook")).toBe("knoflook");
    expect(lineName("kipfilet", "kippenborst")).toBe("kippenborst");
    expect(lineName("ui", "ajuin")).toBe("ui");
  });
});
