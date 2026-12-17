import { describe, expect, it } from "vitest";
import type { Recipe } from "../types";
import { estimateStale, macrosFromEstimate, needsEstimate, toEstimate } from "./estimate";
import { ingredientsHash } from "./healthier";
import { autoTags } from "./tags";
import { parseIngredients } from "./units";

let n = 0;
const ingredienten = (text: string) => parseIngredients(text, () => `i${++n}`, "bron");
const EMPTY = { perPortie: null, per100g: null, dekking: null };
// Test values (not real AI output).
const schatting = (basis: string, overrides = {}) => ({
  basis, totaal: { kcal: 2400, eiwit: 180, koolhydraten: 200, vet: 90 }, porties: null, gemaakt: null, betrouwbaarheid: "midden" as const, toelichting: null, ...overrides,
});
const recipe = (overrides: Partial<Recipe> = {}): Recipe => ({
  id: "r1", titel: { waarde: "Kip met rijst", herkomst: "handmatig" }, bron: { type: "eigen", url: null, auteur: null, geimporteerdOp: null }, foto: null,
  porties: { waarde: 4, herkomst: "handmatig" }, tijden: { voorbereiding: null, totaal: null }, ingredienten: ingredienten("600 g kipfilet\n300 g rijst"),
  stappen: [], macros: EMPTY, tags: [], verwijderdeAutoTags: [], notities: null, gegeten: true, gemaakt: { laatst: null, aantal: 0 }, score: null, favoriet: false,
  ...overrides,
} as Recipe);

describe("AI-schatting van de voedingswaarden (BR-REC-63)", () => {
  it("deelt het totaal door de porties; andere porties vragen geen nieuwe schatting", () => {
    const estimate = schatting("abcdef01");
    expect(macrosFromEstimate(estimate, 4).perPortie).toEqual({
      kcal: { waarde: 600, herkomst: "geschat", betrouwbaarheid: "midden" },
      eiwit: { waarde: 45, herkomst: "geschat", betrouwbaarheid: "midden" },
      koolhydraten: { waarde: 50, herkomst: "geschat", betrouwbaarheid: "midden" },
      vet: { waarde: 22.5, herkomst: "geschat", betrouwbaarheid: "midden" },
    });
    expect(macrosFromEstimate(estimate, 6).perPortie!.kcal!.waarde).toBe(400);
    // Without portions: the portions AI assumed, else no per-portion values.
    expect(macrosFromEstimate({ ...estimate, porties: 3 }, null).perPortie!.kcal!.waarde).toBe(800);
    expect(macrosFromEstimate(estimate, null).perPortie).toBeNull();
  });

  it("schat bij bewaren alleen als het nodig is", () => {
    const fresh = recipe();
    expect(needsEstimate(fresh)).toBe(true);
    const estimated = recipe({ ingredienten: fresh.ingredienten, macros: macrosFromEstimate(schatting(ingredientsHash(fresh.ingredienten)), 4) });
    expect(needsEstimate(estimated)).toBe(false);
    expect(estimateStale(estimated)).toBe(false);
    // Other ingredients than the estimate was made for.
    const changed = { ...estimated, ingredienten: ingredienten("600 g kipfilet\n300 g rijst\n100 g kaas") };
    expect(estimateStale(changed)).toBe(true);
    expect(needsEstimate(changed)).toBe(true);
    // Own values and a calculation from linked ingredients are never replaced by themselves.
    expect(needsEstimate(recipe({ macros: { ...EMPTY, perPortie: { kcal: { waarde: 500, herkomst: "handmatig" }, eiwit: null, koolhydraten: null, vet: null } } }))).toBe(false);
    expect(needsEstimate(recipe({ macros: { perPortie: { kcal: { waarde: 500, herkomst: "geschat", betrouwbaarheid: "midden" }, eiwit: null, koolhydraten: null, vet: null }, per100g: null, dekking: 0.9 } }))).toBe(false);
    expect(needsEstimate(recipe({ ingredienten: [] }))).toBe(false);
  });

  it("'Schat alle recepten' slaat recepten met een schatting, eigen waarden of zonder ingrediënten over", () => {
    const own = recipe({ id: "own", macros: { ...EMPTY, perPortie: { kcal: { waarde: 500, herkomst: "handmatig" }, eiwit: null, koolhydraten: null, vet: null } } });
    const done = recipe({ id: "done", macros: macrosFromEstimate(schatting("abcdef01"), 4) });
    const calculated = recipe({ id: "calc", macros: { perPortie: { kcal: { waarde: 500, herkomst: "geschat", betrouwbaarheid: "midden" }, eiwit: null, koolhydraten: null, vet: null }, per100g: null, dekking: 0.9 } });
    expect(toEstimate([recipe({ id: "new" }), own, done, calculated, recipe({ id: "leeg", ingredienten: [] })]).map((entry) => entry.id)).toEqual(["new", "calc"]);
  });

  it("automatische tags werken met een geschatte waarde (eiwitrijk)", () => {
    const estimated = recipe({ macros: macrosFromEstimate(schatting("abcdef01"), 4) });
    expect(autoTags(estimated, new Map()).map((tag) => tag.naam)).toContain("eiwitrijk");
  });
});
