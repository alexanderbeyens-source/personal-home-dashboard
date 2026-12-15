import { describe, expect, it } from "vitest";
import type { LibraryEntry, Recipe } from "../types";
import { applyVariantsLocally, compareMacros, ingredientsHash, ownRecipeFrom, staleVariant, variantIngredients, variantRecipe, type Variant } from "./healthier";
import { libraryResolver } from "./nutrition";
import { contributionsFor } from "./shopping";
import { parseIngredients } from "./units";

// Test values per 100 g (not NEVO data).
const entry = (key: string, kcal: number, eiwit: number, koolhydraten: number, vet: number): LibraryEntry => ({
  key, naam: key, bron: { type: "nevo", code: "1", naam: key, versie: "2099" }, per100g: { kcal, eiwit, koolhydraten, vet }, stukgewicht: null, dichtheid: null, gewijzigd: null,
});
const LIBRARY = new Map([
  ["pasta", entry("pasta", 350, 12, 70, 2)],
  ["room", entry("room", 300, 2, 3, 30)],
  ["magere kwark", entry("magere kwark", 60, 10, 4, 0)],
  ["gehakt", entry("gehakt", 250, 18, 0, 20)],
]);
const resolve = libraryResolver(LIBRARY);

const RECIPE: Recipe = {
  id: "11111111-1111-4111-8111-111111111111",
  titel: { waarde: "Testpasta", herkomst: "handmatig" },
  bron: { type: "website", url: "https://voorbeeld.test/recept", auteur: null, geimporteerdOp: null },
  foto: null,
  porties: { waarde: 2, herkomst: "handmatig" },
  tijden: { voorbereiding: null, totaal: null },
  ingredienten: parseIngredients("200 g pasta\n200 g room\n300 g gehakt", (() => { let n = 0; return () => `i${++n}`; })(), "handmatig"),
  stappen: [],
  macros: { perPortie: null, per100g: null, dekking: null },
  tags: [{ naam: "italiaans", categorie: "keuken", herkomst: "handmatig" }],
  verwijderdeAutoTags: [],
  notities: null,
  gegeten: true,
  gemaakt: { laatst: "2026-12-01", aantal: 3 },
  score: 8,
  favoriet: true,
  aangemaakt: null,
  gewijzigd: null,
  varianten: [],
};

const VARIANT: Variant = {
  id: "22222222-2222-4222-8222-222222222222",
  receptId: RECIPE.id,
  gemaakt: "2026-12-15T10:00:00.000Z",
  model: "test",
  basis: ingredientsHash(RECIPE.ingredienten),
  ruilingen: [
    { id: "r1", origineelId: "i2", nieuw: "150 g magere kwark", uitleg: "Minder vet.", doelen: ["kcal", "eiwit"], aan: true },
    { id: "r2", origineelId: null, nieuw: "1 rode paprika", uitleg: "Extra groente.", doelen: ["groente"], aan: true },
  ],
  kleinerePortie: { factor: 0.8, uitleg: "Iets kleiner.", aan: false },
  weggelaten: 1,
};

describe("gezondere variant: ingrediënten", () => {
  it("een ruiling vervangt op dezelfde plaats, een toevoeging komt achteraan", () => {
    const list = variantIngredients(RECIPE, VARIANT);
    expect(list.map((ingredient) => ingredient.naam.waarde)).toEqual(["pasta", "magere kwark", "gehakt", "rode paprika"]);
    expect(list[1]).toMatchObject({ id: "v-r1", hoeveelheid: { waarde: 150, herkomst: "geschat" }, eenheid: { waarde: "g" } });
    // Off: the original comes back.
    expect(variantIngredients(RECIPE, VARIANT, { aan: new Set() }).map((ingredient) => ingredient.naam.waarde)).toEqual(["pasta", "room", "gehakt"]);
  });

  it("een kleinere portie schaalt alle hoeveelheden", () => {
    const list = variantIngredients(RECIPE, VARIANT, { portie: true });
    expect(list[0].hoeveelheid).toMatchObject({ waarde: 160, herkomst: "omgerekend" });
    expect(list[1].hoeveelheid?.waarde).toBe(120);
  });

  it("de vingerafdruk ziet een gewijzigd recept", () => {
    expect(staleVariant(RECIPE, VARIANT)).toBe(false);
    expect(staleVariant({ ...RECIPE, ingredienten: RECIPE.ingredienten.slice(1) }, VARIANT)).toBe(true);
  });
});

describe("gezondere variant: macro's", () => {
  it("Scenario: vergelijking per portie en het effect per ruiling, door de app berekend", () => {
    const result = compareMacros(RECIPE, VARIANT, resolve);
    expect(result.perPortie).toBe(true);
    // Original: (700 + 600 + 750) / 2 kcal.
    expect(result.origineel?.kcal).toBeCloseTo(1025);
    // Room (600 kcal) → kwark (90 kcal): −255 per portion.
    expect(result.effecten.get("r1")?.kcal).toBeCloseTo(-255);
    expect(result.effecten.get("r1")?.eiwit).toBeCloseTo(5.5);
    // Paprika is not linked: effect unknown, the total is incomplete, and NEVO is asked.
    expect(result.effecten.get("r2")).toBeNull();
    expect(result.onvolledig).toBe(true);
    expect(result.nieuweNamen).toEqual(["rode paprika"]);
    expect(result.aangepast?.kcal).toBeCloseTo(770);
    expect(result.herkomst).toBe("geschat");
  });

  it("Scenario: een ruiling uitzetten past de vergelijking aan", () => {
    const off = compareMacros(RECIPE, VARIANT, resolve, { aan: new Set(["r2"]) });
    expect(off.aangepast?.kcal).toBeCloseTo(1025);
    expect(off.onvolledig).toBe(true);
    const onlyKwark = compareMacros(RECIPE, VARIANT, resolve, { aan: new Set(["r1"]) });
    expect(onlyKwark.onvolledig).toBe(false);
    expect(compareMacros(RECIPE, VARIANT, resolve, { aan: new Set(["r1"]), portie: true }).aangepast?.kcal).toBeCloseTo(616);
    expect(onlyKwark.effecten.get("portie")?.kcal).toBeCloseTo(-154);
  });
});

describe("gezondere variant: lijst en eigen recept", () => {
  it("Scenario: de gezondere versie op de boodschappenlijst geeft magere kwark in plaats van room", () => {
    const entries = contributionsFor([{ recipe: variantRecipe(RECIPE, VARIANT), porties: 2, soort: "planning", datum: "2026-12-16", moment: "diner" }]);
    const keys = entries.map((entry) => entry.key);
    expect(keys).toContain("magere kwark");
    expect(keys).not.toContain("room");
  });

  it("Scenario: opslaan als eigen recept: nieuw, met tag en link, niet gegeten", () => {
    const own = ownRecipeFrom(RECIPE, VARIANT, resolve, "33333333-3333-4333-8333-333333333333", "2026-12-15T10:00:00.000Z");
    expect(own).toMatchObject({
      id: "33333333-3333-4333-8333-333333333333",
      titel: { waarde: "Testpasta (gezonder)" },
      bron: { type: "eigen", url: null },
      gegeten: false, score: null, favoriet: false, gemaakt: { laatst: null, aantal: 0 },
      notities: `Gezondere variant van Testpasta: /recepten/${RECIPE.id}`,
    });
    expect(own.tags.map((tag) => tag.naam)).toEqual(["italiaans", "gezondere variant"]);
    expect(own.macros.perPortie?.kcal?.waarde).toBe(770);
    expect(own.ingredienten[1]).toMatchObject({ ingredientKey: "magere kwark" });
    // The original is not touched.
    expect(RECIPE.ingredienten[1].naam.waarde).toBe("room");
  });

  it("schakelaars worden lokaal meteen getoond", () => {
    const [next] = applyVariantsLocally([VARIANT], [{ type: "toggle", variantId: VARIANT.id, ruilingId: "r1", aan: false }, { type: "toggle", variantId: VARIANT.id, ruilingId: "portie", aan: true }]);
    expect(next.ruilingen[0].aan).toBe(false);
    expect(next.kleinerePortie?.aan).toBe(true);
    expect(applyVariantsLocally([VARIANT], [{ type: "delete", receptId: RECIPE.id }])).toEqual([]);
  });
});
